//! Slayarr Requests for Ferrofin. The browser talks to this plugin, and only this plugin talks to Slayarr, because the
//! request key must never reach a browser. The web page in ../../web is shared with the Jellyfin plugin.

#[allow(clippy::too_many_arguments)]
mod bindings {
    wit_bindgen::generate!({path: "wit", world: "plugin"});
}
mod memory;
mod routes;
mod slayarr;

use bindings::*;

use serde_json::Value;

const ID: &str = env!("FERROFIN_PLUGIN_GUID");
const VERSION: &str = env!("CARGO_PKG_VERSION");

struct Plugin;

impl Guest for Plugin {
    fn descriptor() -> PluginDescriptor {
        PluginDescriptor { id: ID.into(), name: env!("FERROFIN_PLUGIN_NAME").into(), version: VERSION.into(), description: env!("FERROFIN_PLUGIN_DESCRIPTION").into() }
    }
    fn default_config() -> String {
        r#"{"SlayarrUrl":"","RequestKey":""}"#.into()
    }
    fn config_pages() -> Vec<ConfigPage> {
        let page = include_str!("../../web/settings.html").replace("{{PLUGIN}}", ID).replace("{{API}}", &format!("Plugins/{ID}/web"));
        vec![ConfigPage { name: "SlayarrRequests".into(), content: page.into_bytes(), enable_in_main_menu: false }]
    }
    fn declared_egress() -> Vec<String> {
        env!("FERROFIN_PLUGIN_EGRESS").split(',').filter(|e| !e.is_empty()).map(str::to_owned).collect()
    }
    fn web_transforms() -> Vec<WebTransform> {
        // The address is relative, so that it also works below a base URL. The version makes browsers load a new one.
        let tag = format!(r#"<script defer src="../Plugins/{ID}/web/requests.js?v={VERSION}" data-api="Plugins/{ID}/web"></script></body>"#);
        vec![WebTransform { path_pattern: "index.html".into(), search: "</body>".into(), replace: tag }]
    }
    fn handle_request(request: PluginRequest) -> PluginResponse {
        routes::answer(&request)
    }
    /// A request names its user by ID only. The names come from the server's own events, never from the browser.
    fn on_event(_name: String, event: String) {
        if let Ok(event) = serde_json::from_str::<Value>(&event) {
            slayarr::learn(&event);
        }
    }

    fn provider_info() -> Option<ProviderDescriptor> {
        None
    }
    fn scan_targets() -> Vec<String> {
        vec![]
    }
    fn scan_media(_: ItemSummary) -> Result<(), String> {
        Ok(())
    }
    fn tasks() -> Vec<TaskDescriptor> {
        vec![]
    }
    fn run_task(task: String) -> Result<(), String> {
        Err(format!("Unknown task {task}"))
    }
    fn remote_images(_: ItemSummary) -> Result<Vec<ImageCandidate>, String> {
        Ok(vec![])
    }
    fn metadata_lookup(_: ItemSummary, _: Vec<(String, String)>) -> Result<Option<MetadataResult>, String> {
        Ok(None)
    }
}
bindings::export!(Plugin with_types_in bindings);
