use crate::{api::ApiClient, models::Session};
use egui::{Context, OpenUrl, Ui};

pub const EXTERNAL_CHAT_URL: &str = "https://chat.kiyo.vn";

#[derive(Default)]
pub struct ChatView {
    opened_once: bool,
}

impl ChatView {
    pub fn render_fullscreen(
        &mut self,
        ctx: &Context,
        _session: &Session,
        _api: &ApiClient,
    ) -> bool {
        let mut go_back = false;
        if !self.opened_once {
            self.opened_once = true;
            ctx.open_url(OpenUrl::new_tab(EXTERNAL_CHAT_URL));
        }
        egui::CentralPanel::default().show(ctx, |ui| {
            ui.vertical_centered(|ui| {
                ui.add_space(48.0);
                ui.heading("Chat - chat.kiyo.vn");
                ui.add_space(8.0);
                ui.label("Tinh nang Chat da chuyen sang https://chat.kiyo.vn.");
                ui.add_space(16.0);
                if ui.button("Mo https://chat.kiyo.vn").clicked() {
                    ctx.open_url(OpenUrl::new_tab(EXTERNAL_CHAT_URL));
                }
                ui.add_space(8.0);
                if ui.button("Quay lai Bang dieu khien").clicked() {
                    self.opened_once = false;
                    go_back = true;
                }
            });
        });
        go_back
    }

    pub fn render_route(
        &mut self,
        ui: &mut Ui,
        ctx: &Context,
        _session: &Session,
        _api: &ApiClient,
        _path: &str,
    ) {
        ui.vertical(|ui| {
            ui.heading("Chat - chat.kiyo.vn");
            ui.add_space(8.0);
            ui.label("Bam nut ben duoi de mo trang chat.kiyo.vn.");
            ui.add_space(12.0);
            if ui.button("Mo https://chat.kiyo.vn").clicked() {
                ctx.open_url(OpenUrl::new_tab(EXTERNAL_CHAT_URL));
            }
        });
    }
}
