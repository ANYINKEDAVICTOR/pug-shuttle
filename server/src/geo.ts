import type { Coordinate, GraphNode, RoadGraph } from "./types";
import { optimizeRoute } from "./astar";
import { haversineMeters } from "./geoMath";

export { haversineMeters } from "./geoMath";

function nearestNode(position: Coordinate, nodes: GraphNode[]): GraphNode | undefined {
  return nodes.reduce<GraphNode | undefined>((closest, node) => {
    if (!closest || haversineMeters(position, node) < haversineMeters(position, closest)) return node;
    return closest;
  }, undefined);
}

export function remainingRouteDistanceKm(
  position: Coordinate,
  stop: Coordinate & { nodeId: string },
  graph: RoadGraph,
): number | null {
  const nearest = nearestNode(position, graph.nodes);
  if (!nearest) return null;
  const route = optimizeRoute(graph, nearest.id, stop.nodeId);
  if (!route) return null;
  return haversineMeters(position, nearest) / 1000 + route.distanceKm;
}

export function estimatedEtaMinutes(distanceKm: number, speedKph: number): number {
  return Math.max(0, Math.ceil(distanceKm / Math.max(speedKph, 18) * 60));
}
