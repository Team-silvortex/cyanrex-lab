//! A private test CA belongs only to the requesting client. No browser or system trust changes.
use crate::{fixture::Prepared, login_fixture};
use reqwest::{header, Certificate, Client, StatusCode};
use serde_json::{json, Value};
use std::time::Duration;

fn client(ca: Option<Certificate>) -> Client {
    let mut builder = Client::builder()
        .no_proxy()
        .https_only(true)
        .http1_only()
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(Duration::from_secs(3))
        .timeout(Duration::from_secs(20));
    if let Some(ca) = ca {
        builder = builder.add_root_certificate(ca);
    }
    builder.build().unwrap()
}

pub(super) struct Owner {
    origin: String,
    client: Client,
    cookie: header::HeaderValue,
}
impl Owner {
    pub(super) async fn sign_in(p: &Prepared<'_>) -> Self {
        let input = p.input();
        let origin = input["origin"].as_str().unwrap().to_owned();
        let shell = format!("{origin}/platform/");
        let handshake = client(None).get(&shell).send().await;
        assert!(handshake.is_err_and(|error| error.is_connect()));
        let ca = std::fs::read(input["ca_file"].as_str().unwrap()).unwrap();
        let client = client(Some(Certificate::from_pem(&ca).unwrap()));
        let response = client.get(shell).send().await.unwrap();
        assert_eq!(response.status(), StatusCode::OK);
        assert!(response
            .text()
            .await
            .unwrap()
            .contains("data-collaboration=\"enabled\""));
        let login = client
            .post(format!("{origin}/platform/v1/session/login"))
            .header(header::ORIGIN, &origin)
            .header("X-Cyanrex-Platform-Request", "1")
            .json(&json!({"schema_version":1, "username":input["username"],
                "password":input["password"], "otp":login_fixture::otp()}))
            .send()
            .await
            .unwrap();
        assert_eq!(login.status(), StatusCode::OK);
        let cookies = login.headers().get_all(header::SET_COOKIE);
        assert_eq!(cookies.iter().count(), 1);
        let line = cookies.iter().next().unwrap().to_str().unwrap();
        let pair = line
            .strip_suffix("; Path=/platform/v1; HttpOnly; SameSite=Strict; Secure")
            .unwrap();
        assert!(pair.starts_with("cyanrex_platform_session="));
        let mut cookie = header::HeaderValue::from_str(pair).unwrap();
        cookie.set_sensitive(true);
        Self {
            origin,
            client,
            cookie,
        }
    }

    pub(super) async fn audience(&self, status: StatusCode, config: &Value) {
        let response = self
            .client
            .post(format!("{}/platform/v1/reviews/audience", self.origin))
            .header(header::ORIGIN, &self.origin)
            .header("X-Cyanrex-Platform-Request", "1")
            .header(header::COOKIE, self.cookie.clone())
            .json(&json!({"schema_version":1}))
            .send()
            .await
            .unwrap();
        assert_eq!(response.status(), status);
        assert!(response.headers().get(header::SET_COOKIE).is_none());
        let data: Value = response.json().await.unwrap();
        if status == StatusCode::OK {
            assert!(data["owner_id"] == config["owner"]["principal_id"]);
            assert!(data["policy"] == config["policy"]);
            assert!(data["reviewers"]
                .as_array()
                .is_some_and(|list| list.len() == 2));
        } else {
            assert!(data.get("owner_id").is_none() && data.get("reviewers").is_none());
        }
    }
}
