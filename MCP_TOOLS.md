# REA MCP tool inventory

The REA tool names below are from the host-provided catalog. The exact schemas
for the browser scenario and passive browser/network tools were inspected with
`tool_search`; the scenario action/capture details were also read from REA
guidance before use. The host did not expose a `tools/list` action or full
schemas for the unused catalog tools, which are marked `not inspected` rather
than guessing parameter names.

## Browser-analysis tools selected for this project

| Tool | Purpose | Required inputs / use |
|---|---|---|
| `rea-capture_browser_scenario` | Drive the local app and retain browser evidence. | `actions`, `browser`, `start_url`; optional `capture`, `environment`, `detail`. Used for one student demo login and Home DOM/accessibility capture. |
| `rea-inspect_web_page` | Passively inspect a selected page DOM, accessibility tree, network, console and storage. | `cdp_endpoint`, `target_id`. Not invoked. |
| `rea-analyze_web_bundle` | Analyze scripts loaded by a selected local page for route and endpoint candidates. | Not inspected; not invoked. |
| `rea-inspect_web_network_capture` | Inspect a saved local HAR/mitmproxy/SAZ/qlog capture. | `capture_path`, `format`. Not invoked; no local capture file was available. |
| `rea-list_browser_targets` | List browser pages on a loopback CDP endpoint. | `cdp_endpoint`. Not invoked. |
| `rea-search_guidance` | Find installed REA guidance sections. | `query`. Used to find scenario guidance. |
| `rea-read_guidance_section` | Read a guidance section found by search. | `locator`. Used before the scenario. |

`rea-inspect_web_network_capture` is not used unless a local capture file is
available; it does not fetch or replay recorded URLs. The scenario tool uses
`browser`, `start_url`, and `actions`; its optional `capture` object requests
screenshots, DOM, accessibility, network, console, and storage evidence.

The scenario action fields and capture options were read from installed REA
guidance before use. The local scenario completed successfully: Chromium signed
in with the development student demo flow and captured the Home DOM/accessibility
tree. It retained no network transactions or event families and used REA's
default viewport; 390×844 light/dark screenshots were verified separately with
the local Playwright render suite.

## Job coverage

| Job | Coverage |
|---|---|
| Visual verification | Playwright generated 34 final local screenshots at 390×844 for Home, Map, Stops, History and Profile in light/dark; two diagnostic failure captures bring the evidence directory to 36 images. REA supplied a Home DOM/accessibility tree only at its default viewport. Login, Notifications, Help, Timetable and Onboarding were not visually captured at 390×844. |
| Runtime health | UNVERIFIED by REA. No console/network event families were retained, no failed-preference payload/status or request-rate measurements were captured. |
| Accessibility/interactions | Partial: REA Home accessibility tree and Playwright touch/layout checks. Keyboard traversal, complete interactive-name inventory and 130% scaling were not run. |
| Bundle/security | No REA bundle/APK analysis. Source review and local server verification found/fixed public ID-document reads; production bundle and endpoint matrix remain UNVERIFIED. |
| Protocol/data flow | UNVERIFIED by REA. No WebSocket capture, reconnect replay, or throttled/offline network scenario. |

The verified action shapes used `click` and `wait_for` with a `locator`
(`kind: role`, `role`, `name`) and per-step `timeout_ms`. Capture options read
from guidance were `after_each_step`, `at_end`, `events`, `network`, and
`limits`; the run used only `accessibility` and `dom`. No REA screenshot,
console, storage, or network capture is claimed.

## Complete catalog

Required-input schemas for rows below were not inspected because these tools
were not invoked for this local web-app task.

| Tool | One-line purpose | Required inputs |
|---|---|---|
| `act_on_build_computer` | Operate a build-computer session. | Not inspected. |
| `address_name` | Resolve a name at a binary address. | Not inspected. |
| `address_to_file_offset` | Map a virtual address to a file offset. | Not inspected. |
| `analyze_function` | Analyze a selected native function. | Not inspected. |
| `analyze_javascript_application` | Analyze a JavaScript application. | Not inspected. |
| `analyze_swift_types` | Analyze Swift type metadata. | Not inspected. |
| `analyze_web_bundle` | Analyze scripts from a browser target. | See used-tool schema above. |
| `annotate_native_function` | Annotate a native function. | Not inspected. |
| `audit_release_exposure` | Audit a release artifact for exposed material. | Not inspected. |
| `batch_decompile` | Decompile a batch of binary functions. | Not inspected. |
| `binary_overview` | Summarize an opened binary. | Not inspected. |
| `binary_session` | Inspect the binary-analysis session and capabilities. | Not inspected. |
| `build_call_path` | Build a call path through native code. | Not inspected. |
| `build_reconstruction_obligation_ledger` | Track reconstruction evidence obligations. | Not inspected. |
| `capture_adb_screen` | Capture an Android device screen. | Not inspected. |
| `capture_browser_scenario` | Drive and capture a browser scenario. | See used-tool schema above. |
| `capture_electron_scenario` | Drive and capture an Electron scenario. | Not inspected. |
| `capture_native_ui_scenario` | Drive and capture native UI interactions. | Not inspected. |
| `capture_process_scenario` | Capture a process scenario. | Not inspected. |
| `capture_web_screenshot` | Capture a browser-page screenshot. | Not inspected. |
| `check_build_task` | Check a build task's status. | Not inspected. |
| `close_binary` | Close an opened binary. | Not inspected. |
| `close_build_computer` | Close a build-computer session. | Not inspected. |
| `close_frida_session` | Close a Frida session. | Not inspected. |
| `close_gdb_session` | Close a GDB session. | Not inspected. |
| `close_rizin_debug_session` | Close a Rizin debug session. | Not inspected. |
| `collect_adb_bugreport` | Collect an Android bug report. | Not inspected. |
| `comment` | Add an investigation comment. | Not inspected. |
| `compare_application_versions` | Compare two application versions. | Not inspected. |
| `compare_artifacts` | Compare two artifacts. | Not inspected. |
| `compare_bundles` | Compare two application bundles. | Not inspected. |
| `compare_functions` | Compare two native functions. | Not inspected. |
| `compare_javascript_export_shapes` | Compare JavaScript export shapes. | Not inspected. |
| `compare_managed_members` | Compare managed-code members. | Not inspected. |
| `compare_process_captures` | Compare process captures. | Not inspected. |
| `compare_source_to_bundle` | Compare source files with a bundle. | Not inspected. |
| `compare_static_and_observed_endpoints` | Compare static endpoint candidates with observed traffic. | Not inspected. |
| `compare_wasm_interfaces` | Compare WebAssembly interfaces. | Not inspected. |
| `compare_web_captures` | Compare browser captures. | Not inspected. |
| `compare_web_screenshots` | Compare browser screenshots. | Not inspected. |
| `correlate_static_and_runtime` | Correlate static analysis and runtime evidence. | Not inspected. |
| `current_address` | Read the current binary address. | Not inspected. |
| `current_document` | Read the current investigation document. | Not inspected. |
| `current_procedure` | Read the current procedure. | Not inspected. |
| `cutter_command` | Run a Cutter command. | Not inspected. |
| `decode_android_resources` | Decode Android package resources. | Not inspected. |
| `decode_interface_builder` | Decode Apple Interface Builder resources. | Not inspected. |
| `decode_signal_recording` | Decode a signal recording. | Not inspected. |
| `decompile_all` | Decompile all selected binary functions. | Not inspected. |
| `decompile_jeb_item` | Decompile a JEB item. | Not inspected. |
| `demangle_swift` | Demangle Swift symbols. | Not inspected. |
| `discover_webmcp_tools` | Discover WebMCP tools declared by a page. | Not inspected. |
| `evaluate_reconstruction_coverage` | Evaluate reconstruction evidence coverage. | Not inspected. |
| `execute_rizin_command` | Execute a Rizin analysis command. | Not inspected. |
| `export_build_environment` | Export a build environment. | Not inspected. |
| `export_environment_bundle` | Export a replayable environment bundle from evidence. | `output_directory`, `source`. |
| `export_evidence_bundle` | Export an evidence bundle. | Not inspected. |
| `export_web_scripts` | Export scripts from a selected page. | Not inspected. |
| `extract_artifact` | Extract a file from an artifact. | Not inspected. |
| `extract_firmware` | Extract firmware files. | Not inspected. |
| `extract_uefi_firmware` | Extract UEFI firmware content. | Not inspected. |
| `find_changed_behavior` | Find behavior differences between builds. | Not inspected. |
| `find_xrefs_to_name` | Find binary cross-references to a name. | Not inspected. |
| `frida_session_status` | Read Frida session status. | Not inspected. |
| `gdb_console` | Send a command to a GDB console. | Not inspected. |
| `gdb_session_status` | Read GDB session status. | Not inspected. |
| `get_call_graph` | Retrieve a native call graph. | Not inspected. |
| `get_evidence_bundle` | Retrieve an evidence bundle. | Not inspected. |
| `get_navigation_context` | Retrieve binary navigation context. | Not inspected. |
| `get_objc_classes` | List Objective-C classes. | Not inspected. |
| `get_objc_protocols` | List Objective-C protocols. | Not inspected. |
| `goto_address` | Navigate to a binary address. | Not inspected. |
| `guided_workflows` | List guided reverse-engineering workflows. | Not inspected. |
| `identify_flutter_build` | Identify a Flutter application build. | Not inspected. |
| `import_evidence_bundle` | Import an evidence bundle. | Not inspected. |
| `import_managed_reconstruction` | Import managed-code reconstruction data. | Not inspected. |
| `inline_comment` | Add an inline investigation comment. | Not inspected. |
| `inspect_adb_client` | Inspect the Android Debug Bridge client. | Not inspected. |
| `inspect_adb_device` | Inspect an Android device. | Not inspected. |
| `inspect_adb_display` | Inspect Android display properties. | Not inspected. |
| `inspect_adb_package` | Inspect an installed Android package. | Not inspected. |
| `inspect_adb_window` | Inspect an Android window. | Not inspected. |
| `inspect_address_context` | Inspect binary data around an address. | Not inspected. |
| `inspect_analysis_settings` | Inspect analysis settings. | Not inspected. |
| `inspect_analysis_view` | Read a retained analysis result. | Not inspected. |
| `inspect_android_class` | Inspect an Android class. | Not inspected. |
| `inspect_android_jni_bindings` | Inspect Android JNI bindings. | Not inspected. |
| `inspect_android_method` | Inspect an Android method. | Not inspected. |
| `inspect_android_package` | Inspect an Android package. | Not inspected. |
| `inspect_api_contract` | Inspect an API contract. | Not inspected. |
| `inspect_apk_signature` | Inspect an APK signature. | Not inspected. |
| `inspect_apktool_client` | Inspect an Apktool client. | Not inspected. |
| `inspect_apple_ips` | Inspect an Apple IPS artifact. | Not inspected. |
| `inspect_artifact` | Inspect a local artifact. | Not inspected. |
| `inspect_asset_catalog` | Inspect an Apple asset catalog. | Not inspected. |
| `inspect_binary_hardening` | Inspect binary hardening features. | Not inspected. |
| `inspect_binary_layout` | Inspect a binary's layout. | Not inspected. |
| `inspect_byte_entropy` | Measure binary byte entropy. | Not inspected. |
| `inspect_dart_aot` | Inspect Dart ahead-of-time artifacts. | Not inspected. |
| `inspect_desktop_application` | Inspect a desktop application. | Not inspected. |
| `inspect_devicetree` | Inspect a device tree. | Not inspected. |
| `inspect_dwarf_units` | Inspect DWARF compilation units. | Not inspected. |
| `inspect_electron_fuses` | Inspect Electron fuse settings. | Not inspected. |
| `inspect_electron_page` | Inspect a selected Electron page. | `cdp_endpoint`, `target_id`. |
| `inspect_elf_debug_link` | Inspect ELF debug-link metadata. | Not inspected. |
| `inspect_elf_dependencies` | Inspect ELF dependencies. | Not inspected. |
| `inspect_elf_notes` | Inspect ELF notes. | Not inspected. |
| `inspect_elf_unwind_ranges` | Inspect ELF unwind ranges. | Not inspected. |
| `inspect_erlang_beam` | Inspect Erlang BEAM bytecode. | Not inspected. |
| `inspect_evm_interface` | Inspect an EVM contract interface. | Not inspected. |
| `inspect_firmware_regions` | Inspect firmware regions. | Not inspected. |
| `inspect_go_binary` | Inspect a Go binary. | Not inspected. |
| `inspect_gpu_code_objects` | Inspect GPU code objects. | Not inspected. |
| `inspect_il2cpp_metadata` | Inspect Unity IL2CPP metadata. | Not inspected. |
| `inspect_jeb_client` | Inspect the JEB client. | Not inspected. |
| `inspect_kernel_build_config` | Inspect kernel build configuration. | Not inspected. |
| `inspect_kernel_module` | Inspect a kernel module. | Not inspected. |
| `inspect_keyed_archive` | Inspect an Apple keyed archive. | Not inspected. |
| `inspect_macho` | Inspect a Mach-O binary. | Not inspected. |
| `inspect_managed_artifact` | Inspect a managed-code artifact. | Not inspected. |
| `inspect_managed_members` | Inspect managed-code members. | Not inspected. |
| `inspect_managed_native_boundaries` | Inspect managed/native boundaries. | Not inspected. |
| `inspect_maven_gradle_metadata` | Inspect Maven or Gradle metadata. | Not inspected. |
| `inspect_model_artifact` | Inspect a model artifact. | Not inspected. |
| `inspect_native_api` | Inspect a native API. | Not inspected. |
| `inspect_native_data_type` | Inspect a native data type. | Not inspected. |
| `inspect_native_dispatch_metadata` | Inspect native dispatch metadata. | Not inspected. |
| `inspect_native_exports` | Inspect native exports. | Not inspected. |
| `inspect_native_initializers` | Inspect native initializers. | Not inspected. |
| `inspect_native_instruction` | Inspect a native instruction. | Not inspected. |
| `inspect_native_load_image` | Inspect a native load image. | Not inspected. |
| `inspect_ntfs_journal` | Inspect NTFS journal records. | Not inspected. |
| `inspect_nuget_nupkg` | Inspect a NuGet package. | Not inspected. |
| `inspect_packet_capture` | Inspect a packet capture. | Not inspected. |
| `inspect_packet_fields` | Inspect fields in a packet capture. | Not inspected. |
| `inspect_pcap_capture` | Inspect a PCAP capture. | Not inspected. |
| `inspect_pcap_client` | Inspect a PCAP client. | Not inspected. |
| `inspect_pe_certificates` | Inspect PE certificates. | Not inspected. |
| `inspect_pe_imports` | Inspect PE imports. | Not inspected. |
| `inspect_pe_load_config` | Inspect PE load configuration. | Not inspected. |
| `inspect_pe_resources` | Inspect PE resources. | Not inspected. |
| `inspect_playwright_trace` | Inspect a Playwright trace. | Not inspected. |
| `inspect_plist` | Inspect a property-list artifact. | Not inspected. |
| `inspect_python_pyc` | Inspect compiled Python bytecode. | Not inspected. |
| `inspect_recorded_crash` | Inspect a recorded crash. | Not inspected. |
| `inspect_rust_binary` | Inspect a Rust binary. | Not inspected. |
| `inspect_signal_decoders` | Inspect signal decoders. | Not inspected. |
| `inspect_signature` | Inspect a file signature. | Not inspected. |
| `inspect_sqlite_database` | Inspect a SQLite database artifact. | Not inspected. |
| `inspect_uefi_firmware` | Inspect UEFI firmware. | Not inspected. |
| `inspect_uefi_nvram` | Inspect UEFI NVRAM. | Not inspected. |
| `inspect_v8_code_cache` | Inspect a V8 code cache. | Not inspected. |
| `inspect_wasm_artifact` | Inspect a WebAssembly artifact. | `path`. |
| `inspect_web_event_listeners` | Inspect browser event listeners. | Not inspected. |
| `inspect_web_network_capture` | Inspect a saved browser network capture. | See used-tool schema above. |
| `inspect_web_page` | Passively inspect a selected browser page. | See used-tool schema above. |
| `inspect_windows_shortcut` | Inspect a Windows shortcut. | Not inspected. |
| `inspect_with_objdump` | Inspect an artifact with objdump. | Not inspected. |
| `install_adb_package` | Install an Android package. | Not inspected. |
| `instrument_with_frida` | Instrument a process with Frida. | Not inspected. |
| `list_adb_devices` | List connected Android devices. | Not inspected. |
| `list_adb_directory` | List an Android device directory. | Not inspected. |
| `list_adb_features` | List Android Debug Bridge features. | Not inspected. |
| `list_adb_packages` | List installed Android packages. | Not inspected. |
| `list_adb_processes` | List Android processes. | Not inspected. |
| `list_adb_services` | List Android services. | Not inspected. |
| `list_architectures` | List binary architectures. | Not inspected. |
| `list_bookmarks` | List analysis bookmarks. | Not inspected. |
| `list_browser_targets` | List browser debugging targets. | `cdp_endpoint`. |
| `list_cutter_sessions` | List Cutter sessions. | Not inspected. |
| `list_documents` | List investigation documents. | Not inspected. |
| `list_electron_targets` | List Electron debugging targets. | Not inspected. |
| `list_frida_devices` | List Frida devices. | Not inspected. |
| `list_frida_processes` | List Frida processes. | Not inspected. |
| `list_javascript_runtime_targets` | List JavaScript runtime targets. | Not inspected. |
| `list_jeb_units` | List JEB analysis units. | Not inspected. |
| `list_names` | List names in a binary. | Not inspected. |
| `list_procedures` | List binary procedures. | Not inspected. |
| `list_segments` | List binary segments. | Not inspected. |
| `list_strings` | List binary strings. | Not inspected. |
| `list_unknowns` | List unresolved analysis items. | Not inspected. |
| `load_frida_script` | Load a script into Frida. | Not inspected. |
| `mark_build_checkpoint` | Mark a build checkpoint. | Not inspected. |
| `match_native_functions` | Match native functions across builds. | Not inspected. |
| `measure_build_task` | Measure a build task. | Not inspected. |
| `next_address` | Navigate to the next binary address. | Not inspected. |
| `observe_javascript_runtime` | Observe JavaScript runtime behavior. | Not inspected. |
| `observe_native_calls` | Observe native calls. | Not inspected. |
| `observe_native_ui` | Observe native UI behavior. | Not inspected. |
| `observe_web_execution` | Observe browser execution. | Not inspected. |
| `observe_web_session` | Observe a browser session. | Not inspected. |
| `open_binary` | Open a binary for analysis. | Not inspected. |
| `open_bundle_resources` | Open resources from an app bundle. | Not inspected. |
| `open_jeb_project` | Open a JEB project. | Not inspected. |
| `prev_address` | Navigate to the previous binary address. | Not inspected. |
| `procedure_address` | Read a procedure's address. | Not inspected. |
| `procedure_assembly` | Read procedure assembly. | Not inspected. |
| `procedure_callees` | List procedures called by a function. | Not inspected. |
| `procedure_callers` | List callers of a function. | Not inspected. |
| `procedure_info` | Read procedure metadata. | Not inspected. |
| `procedure_pseudo_code` | Read procedure pseudocode. | Not inspected. |
| `procedure_references` | List procedure references. | Not inspected. |
| `project_android_application_graph` | Build an Android application graph. | Not inspected. |
| `project_apple_application_graph` | Build an Apple application graph. | Not inspected. |
| `project_harmony_application_graph` | Build a Harmony application graph. | Not inspected. |
| `project_managed_application_graph` | Build a managed application graph. | Not inspected. |
| `pull_adb_file` | Pull a file from an Android device. | Not inspected. |
| `pull_adb_package` | Pull an Android package. | Not inspected. |
| `push_adb_file` | Push a file to an Android device. | Not inspected. |
| `read_adb_logcat` | Read Android logcat. | Not inspected. |
| `read_adb_setting` | Read an Android setting. | Not inspected. |
| `read_bytes` | Read bytes from a binary. | Not inspected. |
| `read_function_instructions` | Read native function instructions. | Not inspected. |
| `read_guidance_section` | Read an REA guidance section. | `locator`. |
| `search_guidance` | Search installed REA guidance. | `query`. |
| `compare_process_captures` | Compare process captures and interaction traces. | `left`, `right`. |
| `reconcile_javascript_runtime` | Reconcile JavaScript runtime evidence. | Not inspected. |
| `record_build_consent` | Record build-analysis consent. | Not inspected. |
| `record_unknown` | Record an unresolved analysis item. | Not inspected. |
| `recover_javascript_sources` | Recover JavaScript sources from a bundle. | Not inspected. |
| `reset_investigation` | Reset an investigation. | Not inspected. |
| `resolve_adb_packages` | Resolve Android package identifiers. | Not inspected. |
| `resolve_containing_procedure` | Resolve a procedure containing an address. | Not inspected. |
| `resolve_native_call_targets` | Resolve native call targets. | Not inspected. |
| `resume_frida_session` | Resume a Frida session. | Not inspected. |
| `rizin_debug_command` | Run a Rizin debugger command. | Not inspected. |
| `rizin_debug_session_status` | Read Rizin debug-session status. | Not inspected. |
| `search_android_classes` | Search Android classes. | Not inspected. |
| `search_bytes` | Search binary byte patterns. | Not inspected. |
| `search_guidance` | Search REA guidance. | Not inspected. |
| `search_procedures` | Search binary procedures. | Not inspected. |
| `search_strings` | Search binary strings. | Not inspected. |
| `set_address_name` | Name a binary address. | Not inspected. |
| `set_addresses_names` | Name multiple binary addresses. | Not inspected. |
| `set_bookmark` | Add an analysis bookmark. | Not inspected. |
| `set_comment` | Add an analysis comment. | Not inspected. |
| `set_inline_comment` | Add an inline analysis comment. | Not inspected. |
| `start_adb_activity` | Start an Android activity. | Not inspected. |
| `start_adb_app` | Start an Android app. | Not inspected. |
| `start_build_capture` | Capture a build process. | Not inspected. |
| `start_build_computer` | Start a build-computer session. | Not inspected. |
| `start_frida_session` | Start a Frida session. | Not inspected. |
| `start_gdb_session` | Start a GDB session. | Not inspected. |
| `start_rizin_debug_session` | Start a Rizin debug session. | Not inspected. |
| `stop_adb_app` | Stop an Android app. | Not inspected. |
| `stop_build_capture` | Stop build-process capture. | Not inspected. |
| `trace_android_references` | Trace Android code references. | Not inspected. |
| `trace_application_feature` | Trace an application feature. | Not inspected. |
| `trace_call_path` | Trace a native call path. | Not inspected. |
| `trace_dylib_resolution` | Trace dynamic-library resolution. | Not inspected. |
| `trace_feature` | Trace a feature through an application. | Not inspected. |
| `trace_javascript_semantics` | Trace JavaScript semantic behavior. | Not inspected. |
| `trace_native_ui_action` | Trace a native UI action. | Not inspected. |
| `trace_native_values` | Trace native runtime values. | Not inspected. |
| `trace_web_module_imports` | Trace browser module imports. | Not inspected. |
| `trace_web_source_location` | Trace a browser source location. | Not inspected. |
| `uninstall_adb_package` | Uninstall an Android package. | Not inspected. |
| `unload_frida_script` | Unload a Frida script. | Not inspected. |
| `unset_bookmark` | Remove an analysis bookmark. | Not inspected. |
| `update_analysis_settings` | Update analysis settings. | Not inspected. |
| `update_unknown` | Update an unresolved analysis item. | Not inspected. |
| `verify_managed_native_boundaries` | Verify managed/native boundaries. | Not inspected. |
| `verify_reconstruction` | Verify reconstruction evidence. | Not inspected. |
| `verify_unknown_resolution` | Verify resolution of an unknown. | Not inspected. |
| `xrefs` | Read binary cross-references. | Not inspected. |

## Job coverage

* Visual and interaction capture: `capture_browser_scenario`, with page
  inspection via `inspect_web_page`.
* Runtime console/network: `inspect_web_page`; request and response capture
  depend on the scenario's explicit network options.
* Bundle analysis: `analyze_web_bundle`; release exposure audit tool schema is
  unavailable until searched and the production bundle must be local.
* Protocol capture: browser scenario traffic can expose HTTP/WebSocket shapes;
  saved transport captures use `inspect_web_network_capture`.
* Native-device and APK/AAB jobs are not covered unless a local device/build
  artifact is available. Unavailable evidence will be marked UNVERIFIED.
