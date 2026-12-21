package com.jungjg.smart4ballserver;

import android.app.Activity;
import android.os.Bundle;
import android.speech.tts.TextToSpeech;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;

/** 스마트4구 서버 앱: 폰에서 작은 HTTP 서버를 띄워 점수판 페이지와 경기 상태 API를 제공한다. */
public class MainActivity extends Activity {
    public static final int PORT = 8877;
    private WebView webView;
    private TextToSpeech tts;
    private boolean ttsReady = false;
    private volatile boolean running = false;
    private ServerSocket serverSocket;
    private final Object stateLock = new Object();
    private long rev = 0;
    private String stateJson = null; // 경기 상태 JSON (페이지가 보낸 그대로)

    public class Bridge {
        @JavascriptInterface
        public void speak(String text) {
            if (ttsReady && tts != null) {
                tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, "4ball");
            }
        }
        @JavascriptInterface
        public void keepAwake(boolean on) {
            runOnUiThread(() -> {
                if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            });
        }
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        loadState();
        startServer();
        tts = new TextToSpeech(this, status -> {
            if (status == TextToSpeech.SUCCESS) {
                tts.setLanguage(Locale.KOREAN);
                ttsReady = true;
            }
        });
        webView = new WebView(this);
        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        webView.addJavascriptInterface(new Bridge(), "AndroidBridge");
        webView.loadUrl("http://127.0.0.1:" + PORT + "/");
        setContentView(webView);
    }

    // ---------- 상태 저장 (서버 폰 파일) ----------
    private File stateFile() { return new File(getFilesDir(), "state.json"); }

    private void loadState() {
        try {
            File f = stateFile();
            if (!f.exists()) return;
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            try (InputStream in = new FileInputStream(f)) {
                byte[] buf = new byte[8192]; int n;
                while ((n = in.read(buf)) > 0) bos.write(buf, 0, n);
            }
            String all = bos.toString("UTF-8");
            int nl = all.indexOf('\n');
            if (nl > 0) {
                rev = Long.parseLong(all.substring(0, nl).trim());
                stateJson = all.substring(nl + 1);
                if (stateJson.trim().isEmpty()) stateJson = null;
            }
        } catch (Exception ignored) { }
    }

    private void saveStateLocked() {
        try (FileOutputStream out = new FileOutputStream(stateFile())) {
            out.write((rev + "\n" + (stateJson == null ? "" : stateJson)).getBytes(StandardCharsets.UTF_8));
        } catch (Exception ignored) { }
    }

    // ---------- HTTP 서버 ----------
    private void startServer() {
        running = true;
        new Thread(() -> {
            try {
                serverSocket = new ServerSocket(PORT);
                while (running) {
                    final Socket sock = serverSocket.accept();
                    new Thread(() -> handle(sock)).start();
                }
            } catch (Exception ignored) { }
        }, "4ball-http").start();
    }

    private void handle(Socket sock) {
        try {
            sock.setSoTimeout(10000);
            InputStream in = sock.getInputStream();
            BufferedReader br = new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8));
            String line = br.readLine();
            if (line == null) { sock.close(); return; }
            String[] parts = line.split(" ");
            String method = parts.length > 0 ? parts[0] : "GET";
            String path = parts.length > 1 ? parts[1] : "/";
            int q = path.indexOf('?');
            if (q >= 0) path = path.substring(0, q);
            int contentLength = 0;
            String h;
            while ((h = br.readLine()) != null && !h.isEmpty()) {
                String low = h.toLowerCase(Locale.US);
                if (low.startsWith("content-length:")) {
                    try { contentLength = Integer.parseInt(low.substring(15).trim()); } catch (Exception ignored) { }
                }
            }
            String body = "";
            if (contentLength > 0) {
                char[] buf = new char[contentLength];
                int read = 0;
                while (read < contentLength) {
                    int n = br.read(buf, read, contentLength - read);
                    if (n < 0) break;
                    read += n;
                }
                body = new String(buf, 0, read);
            }
            OutputStream out = sock.getOutputStream();
            if ("/api/state".equals(path) && "GET".equals(method)) {
                synchronized (stateLock) {
                    String json = "{\"rev\":" + rev + ",\"state\":" + (stateJson == null ? "null" : stateJson) + "}";
                    send(out, 200, "application/json; charset=utf-8", json.getBytes(StandardCharsets.UTF_8));
                }
            } else if ("/api/state".equals(path) && "POST".equals(method)) {
                synchronized (stateLock) {
                    if (body.trim().startsWith("{")) {
                        stateJson = body;
                        rev++;
                        saveStateLocked();
                    }
                    send(out, 200, "application/json; charset=utf-8",
                            ("{\"ok\":true,\"rev\":" + rev + "}").getBytes(StandardCharsets.UTF_8));
                }
            } else if ("/api/info".equals(path)) {
                StringBuilder sb = new StringBuilder("{\"port\":").append(PORT).append(",\"addresses\":[");
                List<String> addrs = localAddresses();
                for (int i = 0; i < addrs.size(); i++) {
                    if (i > 0) sb.append(',');
                    sb.append('"').append(addrs.get(i)).append('"');
                }
                sb.append("]}");
                send(out, 200, "application/json; charset=utf-8", sb.toString().getBytes(StandardCharsets.UTF_8));
            } else if ("/".equals(path) || "/index.html".equals(path)) {
                send(out, 200, "text/html; charset=utf-8", readAsset("index.html"));
            } else {
                send(out, 404, "text/plain; charset=utf-8", "not found".getBytes(StandardCharsets.UTF_8));
            }
            out.flush();
            sock.close();
        } catch (Exception ignored) {
            try { sock.close(); } catch (Exception ignored2) { }
        }
    }

    private void send(OutputStream out, int code, String type, byte[] data) throws Exception {
        String head = "HTTP/1.1 " + code + " OK\r\n"
                + "Content-Type: " + type + "\r\n"
                + "Content-Length: " + data.length + "\r\n"
                + "Cache-Control: no-store\r\n"
                + "Access-Control-Allow-Origin: *\r\n"
                + "Connection: close\r\n\r\n";
        out.write(head.getBytes(StandardCharsets.UTF_8));
        out.write(data);
    }

    private byte[] readAsset(String name) {
        try (InputStream in = getAssets().open(name)) {
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            byte[] buf = new byte[8192]; int n;
            while ((n = in.read(buf)) > 0) bos.write(buf, 0, n);
            return bos.toByteArray();
        } catch (Exception e) {
            return "<html><body>asset missing</body></html>".getBytes(StandardCharsets.UTF_8);
        }
    }

    private List<String> localAddresses() {
        List<String> result = new ArrayList<>();
        try {
            for (NetworkInterface ni : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (!ni.isUp() || ni.isLoopback()) continue;
                for (InetAddress addr : Collections.list(ni.getInetAddresses())) {
                    if (addr instanceof Inet4Address && !addr.isLoopbackAddress()) {
                        result.add(addr.getHostAddress());
                    }
                }
            }
        } catch (Exception ignored) { }
        // 핫스팟/와이파이 사설 IP를 앞으로
        Collections.sort(result, (a, b) -> Integer.compare(rank(b), rank(a)));
        return result;
    }

    private int rank(String ip) {
        if (ip.startsWith("192.168.")) return 3;
        if (ip.startsWith("10.")) return 2;
        if (ip.startsWith("172.")) return 1;
        return 0;
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) webView.goBack();
        else super.onBackPressed();
    }

    @Override
    protected void onDestroy() {
        running = false;
        try { if (serverSocket != null) serverSocket.close(); } catch (Exception ignored) { }
        if (tts != null) { tts.stop(); tts.shutdown(); }
        super.onDestroy();
    }
}
