import type { GraphEdge, GraphNode, RoadGraph, RoadCondition } from "./types";
import { haversineMeters } from "./geoMath";

export interface RouteStep {
  nodeId: string;
  name: string;
  g: number;
  h: number;
  f: number;
}

export interface RouteResult {
  pathNodeIds: string[];
  path: string[];
  distanceKm: number;
  cost: number;
  etaMinutes: number;
  steps: RouteStep[];
}

const conditionMultiplier: Record<RoadCondition, number> = {
  normal: 1,
  congested: 2,
  blocked: Number.POSITIVE_INFINITY,
};

function heuristic(from: GraphNode, to: GraphNode): number {
  return haversineMeters(from, to) / 1000;
}

function edgeBetween(edges: GraphEdge[], from: string, to: string): GraphEdge | undefined {
  return edges.find((edge) =>
    (edge.a === from && edge.b === to) || (edge.b === from && edge.a === to));
}

export function optimizeRoute(
  graph: RoadGraph,
  startId: string,
  goalId: string,
  bannedEdgeIds: string[] = [],
  avoidBlocked = true,
): RouteResult | null {
  const nodes = new Map(graph.nodes.map((node) => [node.id, node]));
  const start = nodes.get(startId);
  const goal = nodes.get(goalId);
  if (!start || !goal) return null;

  const open = [{
    nodeId: startId,
    g: 0,
    f: heuristic(start, goal),
    path: [startId],
  }];
  const best = new Map<string, number>();
  const trace: RouteStep[] = [];

  while (open.length > 0) {
    open.sort((left, right) => left.f - right.f);
    const current = open.shift()!;
    const currentNode = nodes.get(current.nodeId)!;
    const h = heuristic(currentNode, goal);
    trace.push({
      nodeId: current.nodeId,
      name: currentNode.name,
      g: current.g,
      h,
      f: current.g + h,
    });

    if (current.nodeId === goalId) {
      let distanceKm = 0;
      for (let index = 1; index < current.path.length; index += 1) {
        const edge = edgeBetween(graph.edges, current.path[index - 1]!, current.path[index]!);
        if (!edge) return null;
        distanceKm += edge.distanceKm;
      }
      return {
        pathNodeIds: current.path,
        path: current.path.map((nodeId) => nodes.get(nodeId)!.name),
        distanceKm,
        cost: Number(current.g.toFixed(1)),
        etaMinutes: Math.round(current.g * 3),
        steps: trace,
      };
    }

    if ((best.get(current.nodeId) ?? Number.POSITIVE_INFINITY) <= current.g) continue;
    best.set(current.nodeId, current.g);

    for (const edge of graph.edges) {
      if (bannedEdgeIds.includes(edge.id)) continue;
      const nextId = edge.a === current.nodeId ? edge.b : edge.b === current.nodeId ? edge.a : null;
      if (!nextId || !nodes.has(nextId)) continue;
      const multiplier = edge.condition === "blocked" && !avoidBlocked
        ? 10
        : conditionMultiplier[edge.condition];
      const weight = edge.distanceKm * multiplier;
      if (!Number.isFinite(weight)) continue;
      const g = current.g + weight;
      open.push({
        nodeId: nextId,
        g,
        f: g + heuristic(nodes.get(nextId)!, goal),
        path: [...current.path, nextId],
      });
    }
  }
  return null;
}

export function optimizeWithAlternative(
  graph: RoadGraph,
  startId: string,
  goalId: string,
  avoidBlocked = true,
): { recommended: RouteResult | null; alternative: RouteResult | null } {
  const recommended = optimizeRoute(graph, startId, goalId, [], avoidBlocked);
  if (!recommended || recommended.pathNodeIds.length < 2) {
    return { recommended, alternative: null };
  }
  const lastEdge = edgeBetween(
    graph.edges,
    recommended.pathNodeIds[recommended.pathNodeIds.length - 2]!,
    recommended.pathNodeIds[recommended.pathNodeIds.length - 1]!,
  );
  return {
    recommended,
    alternative: lastEdge
      ? optimizeRoute(graph, startId, goalId, [lastEdge.id], avoidBlocked)
      : null,
  };
}

export function graphPathCoordinates(graph: RoadGraph, pathNodeIds: string[]) {
  const nodes = new Map(graph.nodes.map((node) => [node.id, node]));
  return pathNodeIds.flatMap((id) => {
    const node = nodes.get(id);
    return node ? [{ latitude: node.latitude, longitude: node.longitude }] : [];
  });
}
