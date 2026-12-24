//! Legacy HTTP surface of the built-in teaching pack. Each group is merged before
//! the host's existing session, role and CSRF middleware in application.rs.
//! The low-privilege platform router never mounts these routes.
use crate::{routes, AppState};
use axum::{
    routing::{get, post},
    Router,
};
use std::sync::Arc;

pub(super) fn authenticated_routes() -> Router<Arc<AppState>> {
    Router::new()
        .route("/scripts", get(routes::scripts::list_scripts))
        .route("/scripts/save", post(routes::scripts::save_script))
        .route("/scripts/delete", post(routes::scripts::delete_script))
        .route("/learning/labs", get(routes::learning::list_labs))
        .route("/learning/attempts", get(routes::learning::list_attempts))
        .route("/learning/attempt", get(routes::learning::get_attempt))
        .route("/ebpf/run", post(routes::ebpf::run_ebpf))
        .route("/ebpf/check", post(routes::ebpf::check_ebpf))
        .route("/ebpf/check/backends", get(routes::ebpf::check_backends))
        .route(
            "/ebpf/check/remote",
            get(routes::ebpf::remote_check_status).post(routes::ebpf::submit_remote_check),
        )
        .route(
            "/ebpf/check/remote/cancel",
            post(routes::ebpf::cancel_remote_check),
        )
        .route("/ebpf/complete", post(routes::ebpf::complete_ebpf))
        .route("/ebpf/detach", post(routes::ebpf::detach_ebpf))
        .route("/ebpf/attachments", get(routes::ebpf::list_attachments))
        .route(
            "/ebpf/attachments/details",
            get(routes::ebpf::list_attachment_details),
        )
        .route("/ebpf/templates", get(routes::ebpf::list_templates))
        .route(
            "/modules/c-headers/selected-metadata",
            get(routes::c_headers::selected_metadata),
        )
}

pub(super) fn staff_routes() -> Router<Arc<AppState>> {
    Router::new()
        .route(
            "/learning/teacher/overview",
            get(routes::learning::teacher_overview),
        )
        .route(
            "/learning/teacher/attempts",
            get(routes::learning::teacher_attempts),
        )
        .route(
            "/learning/teacher/feedback",
            post(routes::learning::save_teacher_feedback),
        )
        .route(
            "/modules/c-headers/catalog",
            get(routes::c_headers::list_headers),
        )
}

pub(super) fn admin_routes() -> Router<Arc<AppState>> {
    Router::new()
        .route(
            "/settings/compiler",
            get(routes::settings::get_compiler_settings)
                .post(routes::settings::update_compiler_settings),
        )
        .route(
            "/modules/c-headers/download",
            post(routes::c_headers::download_header),
        )
        .route(
            "/modules/c-headers/delete",
            post(routes::c_headers::delete_header),
        )
        .route(
            "/modules/c-headers/select",
            post(routes::c_headers::select_header),
        )
}
