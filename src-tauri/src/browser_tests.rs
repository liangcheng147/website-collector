use super::*;
use crate::commands::browser_store;
use reqwest::Client;

fn sandbox(dir: PathBuf) -> Handler {
    let lock = Mutex::new(());
    Arc::new(move |route, input| {
        let _guard = lock.lock().unwrap();
        browser_store::transaction(&dir, &dir, route, input)
    })
}

#[tokio::test]
async fn local_api() {
    let tmp = std::env::temp_dir().join(format!("guiji-{}", rand::random::<u128>()));
    fs::create_dir(&tmp).unwrap();
    let config = Config {
        enabled: true,
        key: "a".repeat(64),
        port: 29120,
    };
    let file = tmp.join("browser.dat");
    config.save(&file).unwrap();
    assert_eq!(Config::load(&file).unwrap().key, config.key);
    #[cfg(windows)]
    assert!(!fs::read(&file)
        .unwrap()
        .windows(64)
        .any(|v| v == config.key.as_bytes()));

    let sock = bind(0).unwrap();
    let port = sock.local_addr().unwrap().port();
    assert!(bind(port).is_err());
    let url = format!("http://127.0.0.1:{port}/v1");
    let auth = Auth::new(port, "test");
    let task = tokio::spawn(listen(sock, auth.clone(), sandbox(tmp.clone())));
    let c = Client::builder().no_proxy().build().unwrap();
    let status = || c.get(format!("{url}/status"));
    assert_eq!(status().send().await.unwrap().status(), 401);
    assert_eq!(
        status()
            .bearer_auth("test")
            .header("origin", "https://example.org")
            .send()
            .await
            .unwrap()
            .status(),
        403
    );
    assert_eq!(
        status()
            .bearer_auth("test")
            .header("host", "example.org")
            .send()
            .await
            .unwrap()
            .status(),
        403
    );
    assert_eq!(
        status().bearer_auth("test").send().await.unwrap().status(),
        200
    );
    let lookup = format!("{url}/lookup");
    assert_eq!(
        c.request(reqwest::Method::OPTIONS, &lookup)
            .header("origin", ORIGIN)
            .send()
            .await
            .unwrap()
            .status(),
        200
    );
    let post = |path: &str| {
        c.post(format!("{url}/{path}"))
            .header("origin", ORIGIN)
            .bearer_auth("test")
    };
    assert_eq!(post("lookup").send().await.unwrap().status(), 415);
    assert_eq!(
        post("lookup")
            .json(&json!({"url":"x".repeat(LIMIT+100)}))
            .send()
            .await
            .unwrap()
            .status(),
        413
    );
    let page = "https://example.org/a";
    let data: Value = post("lookup")
        .json(&json!({"url":page}))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let save = || {
        post("save").json(&json!({"url":page,"revision":data["revision"],"mode":"create","name":"示例","tags":[],"note":"","categoryId":null,"starred":false})).send()
    };
    let (a, b) = tokio::join!(save(), save());
    let mut codes = [a.unwrap().status().as_u16(), b.unwrap().status().as_u16()];
    codes.sort();
    assert_eq!(codes, [200, 409]);
    *auth.token.lock().unwrap() = "Bearer new".into();
    assert_eq!(
        status().bearer_auth("test").send().await.unwrap().status(),
        401
    );
    assert_eq!(
        status().bearer_auth("new").send().await.unwrap().status(),
        200
    );
    auth.active.store(false, Ordering::Release);
    assert_eq!(
        status().bearer_auth("new").send().await.unwrap().status(),
        401
    );
    task.abort();
    let _ = task.await;
    assert!(status().send().await.is_err());
    fs::remove_dir_all(tmp).unwrap();
}

// Spawned by the MV3 smoke test with a generated token, never uses a real library.
#[tokio::test]
#[ignore = "requires an isolated extension browser"]
async fn browser_fixture() {
    let key = std::env::var("GUIJI_FIXTURE_KEY").unwrap();
    assert_eq!(key.len(), 64);
    let tmp = std::env::temp_dir().join(format!("guiji-e2e-{}", rand::random::<u128>()));
    fs::create_dir(&tmp).unwrap();
    let socket = bind(0).unwrap();
    let port = socket.local_addr().unwrap().port();
    let task = tokio::spawn(listen(socket, Auth::new(port, &key), sandbox(tmp.clone())));
    println!("GUIJI_PORT={port}");
    let _ = timeout(
        Duration::from_secs(90),
        tokio::task::spawn_blocking(|| std::io::stdin().read_line(&mut String::new())),
    )
    .await;
    task.abort();
    fs::remove_dir_all(tmp).unwrap();
}
