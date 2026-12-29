import fs from 'node:fs';
import path from 'node:path';

// 1. Patch MainActivity.java: keep screen awake + system bar insets + Back handler + native file downloader
const mainActivityPath = path.join(
  'android',
  'app',
  'src',
  'main',
  'java',
  'in',
  'jeemaincbt',
  'app',
  'MainActivity.java'
);

if (fs.existsSync(mainActivityPath)) {
  const newMainActivity = `package in.jeemaincbt.app;

import android.annotation.SuppressLint;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.View;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import android.widget.Toast;
import androidx.activity.OnBackPressedCallback;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    @SuppressLint("JavascriptInterface")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        // Keep the screen awake during 3-hour mock exams
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        // Ensure crisp dark status/nav bar icons over the light app surface
        WindowInsetsControllerCompat controller =
            WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        if (controller != null) {
            controller.setAppearanceLightStatusBars(true);
            controller.setAppearanceLightNavigationBars(true);
        }

        // Apply status bar, navigation bar, and display cutout padding natively
        // so the top header logo never overlaps the Android clock or system icons
        View contentView = findViewById(android.R.id.content);
        if (contentView != null) {
            contentView.setBackgroundColor(0xFFF5F3EE);
            ViewCompat.setOnApplyWindowInsetsListener(contentView, (v, windowInsets) -> {
                Insets bars = windowInsets.getInsets(
                    WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
                );
                v.setPadding(bars.left, bars.top, bars.right, bars.bottom);
                return windowInsets;
            });
            ViewCompat.requestApplyInsets(contentView);
        }

        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView != null) {
            AndroidDownloaderBridge downloader = new AndroidDownloaderBridge();
            webView.addJavascriptInterface(downloader, "JeeCbtAndroidDownloader");
            webView.setDownloadListener((url, userAgent, contentDisposition, mimetype, contentLength) -> {
                if (url == null || url.isEmpty()) {
                    return;
                }
                if (url.startsWith("http://") || url.startsWith("https://")) {
                    downloader.openExternalUrl(url);
                    return;
                }
                if (url.startsWith("data:")) {
                    int commaIdx = url.indexOf(',');
                    if (commaIdx != -1) {
                        String header = url.substring(0, commaIdx);
                        String base64Body = url.substring(commaIdx + 1);
                        String resolvedMime = (mimetype != null && !mimetype.isEmpty()) ? mimetype : "application/octet-stream";
                        if (header.startsWith("data:")) {
                            String meta = header.substring(5);
                            int semiIdx = meta.indexOf(';');
                            if (semiIdx > 0) {
                                resolvedMime = meta.substring(0, semiIdx);
                            } else if (!meta.isEmpty()) {
                                resolvedMime = meta;
                            }
                        }
                        String name = "jee-cbt-download";
                        if (contentDisposition != null && contentDisposition.contains("filename=")) {
                            int idx = contentDisposition.indexOf("filename=");
                            name = contentDisposition.substring(idx + 9).replace("\\"", "").trim();
                        }
                        downloader.saveBase64File(name, resolvedMime, base64Body);
                    }
                    return;
                }
                if (url.startsWith("blob:")) {
                    String safeUrl = JSONObject.quote(url);
                    String safeMime = JSONObject.quote(mimetype != null ? mimetype : "application/octet-stream");
                    String js =
                        "(function(){" +
                        "fetch(" + safeUrl + ").then(function(r){return r.blob();}).then(function(b){" +
                        "var fr=new FileReader();fr.onloadend=function(){" +
                        "var res=String(fr.result||'');var idx=res.indexOf(',');" +
                        "var b64=idx>=0?res.slice(idx+1):res;" +
                        "var mime=b.type||" + safeMime + ";" +
                        "var ext=mime.indexOf('pdf')>=0?'.pdf':mime.indexOf('png')>=0?'.png':mime.indexOf('json')>=0?'.json':'';" +
                        "if(window.JeeCbtAndroidDownloader){window.JeeCbtAndroidDownloader.saveBase64File('jee-cbt-download'+ext,mime,b64);}" +
                        "};fr.readAsDataURL(b);});" +
                        "})()";
                    webView.post(() -> webView.evaluateJavascript(js, null));
                }
            });
        }

        // Handle Android hardware/gesture Back button properly across overlays, Chapter Window,
        // Instructions, Review, and Exam screens before falling back to WebView history or minimizing.
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView currentWebView = getBridge() != null ? getBridge().getWebView() : null;
                if (currentWebView == null) {
                    moveTaskToBack(true);
                    return;
                }
                currentWebView.evaluateJavascript(
                    "(function(){ return Boolean(window.__jeeCbtHandleBack && window.__jeeCbtHandleBack()); })()",
                    value -> {
                        if ("true".equals(value)) {
                            return;
                        }
                        if (currentWebView.canGoBack()) {
                            currentWebView.goBack();
                        } else {
                            moveTaskToBack(true);
                        }
                    }
                );
            }
        });
    }

    private String sanitizeFileName(String raw) {
        if (raw == null) return "jee-cbt-file";
        String cleaned = raw.trim().replaceAll("[<>:\\"/\\\\\\\\|?*\\\\x00-\\\\x1F]+", "_").replaceAll("^\\\\.+", "");
        if (cleaned.length() > 140) {
            cleaned = cleaned.substring(0, 140);
        }
        return cleaned.isEmpty() ? "jee-cbt-file" : cleaned;
    }

    private class AndroidDownloaderBridge {
        @JavascriptInterface
        public String saveBase64File(String rawFilename, String rawMimeType, String base64Data) {
            String safeName = sanitizeFileName(rawFilename);
            String mimeType = (rawMimeType != null && !rawMimeType.trim().isEmpty())
                ? rawMimeType.trim()
                : "application/octet-stream";
            try {
                String cleanBase64 = base64Data == null ? "" : base64Data.trim();
                int commaIdx = cleanBase64.indexOf(',');
                if (cleanBase64.startsWith("data:") && commaIdx != -1) {
                    cleanBase64 = cleanBase64.substring(commaIdx + 1);
                }
                byte[] bytes = Base64.decode(cleanBase64, Base64.DEFAULT);

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    ContentResolver resolver = getContentResolver();
                    ContentValues values = new ContentValues();
                    values.put(MediaStore.Downloads.DISPLAY_NAME, safeName);
                    values.put(MediaStore.Downloads.MIME_TYPE, mimeType);
                    values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                    values.put(MediaStore.Downloads.IS_PENDING, 1);

                    Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                    if (uri == null) {
                        throw new Exception("Could not create download entry.");
                    }
                    try (OutputStream out = resolver.openOutputStream(uri)) {
                        if (out == null) {
                            throw new Exception("Could not open output stream.");
                        }
                        out.write(bytes);
                        out.flush();
                    } catch (Exception writeErr) {
                        resolver.delete(uri, null, null);
                        throw writeErr;
                    }
                    ContentValues done = new ContentValues();
                    done.put(MediaStore.Downloads.IS_PENDING, 0);
                    resolver.update(uri, done, null, null);
                } else {
                    File dir = getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
                    if (dir == null) {
                        dir = getFilesDir();
                    }
                    if (!dir.exists()) {
                        dir.mkdirs();
                    }
                    File outFile = new File(dir, safeName);
                    try (FileOutputStream fos = new FileOutputStream(outFile)) {
                        fos.write(bytes);
                        fos.flush();
                    }
                }

                runOnUiThread(() ->
                    Toast.makeText(MainActivity.this, "Saved " + safeName + " to Downloads", Toast.LENGTH_LONG).show()
                );
                return "ok:" + safeName;
            } catch (Exception e) {
                String msg = e.getMessage() != null ? e.getMessage() : "Download failed";
                runOnUiThread(() ->
                    Toast.makeText(MainActivity.this, "Download failed: " + msg, Toast.LENGTH_LONG).show()
                );
                return "error:" + msg;
            }
        }

        @JavascriptInterface
        public void openExternalUrl(String url) {
            if (url == null) return;
            String trimmed = url.trim();
            if (!trimmed.startsWith("http://") && !trimmed.startsWith("https://")) {
                return;
            }
            runOnUiThread(() -> {
                try {
                    Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(trimmed));
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(intent);
                } catch (Exception e) {
                    Toast.makeText(MainActivity.this, "Could not open download link.", Toast.LENGTH_SHORT).show();
                }
            });
        }
    }
}
`;
  fs.writeFileSync(mainActivityPath, newMainActivity, 'utf8');
  console.log('Patched MainActivity.java with FLAG_KEEP_SCREEN_ON, WindowInsets, Back handler, and native downloader.');
} else {
  console.warn(`MainActivity.java not found at ${mainActivityPath}`);
}

// 2. Patch res/values/styles.xml: light windowBackground + status/nav bar colors (fixes BUG-2 black flash)
const stylesPath = path.join('android', 'app', 'src', 'main', 'res', 'values', 'styles.xml');
if (fs.existsSync(stylesPath)) {
  const lightStylesXml = `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <style name="AppTheme" parent="Theme.AppCompat.Light.DarkActionBar">
        <item name="colorPrimary">#1E3A8A</item>
        <item name="colorPrimaryDark">#F5F3EE</item>
        <item name="colorAccent">#2563EB</item>
        <item name="android:windowBackground">#F5F3EE</item>
        <item name="android:statusBarColor">#F5F3EE</item>
        <item name="android:windowLightStatusBar">true</item>
        <item name="android:navigationBarColor">#FFFFFF</item>
        <item name="android:windowLightNavigationBar">true</item>
    </style>

    <style name="AppTheme.NoActionBar" parent="Theme.AppCompat.Light.NoActionBar">
        <item name="windowActionBar">false</item>
        <item name="windowNoTitle">true</item>
        <item name="android:windowBackground">#F5F3EE</item>
        <item name="android:background">#F5F3EE</item>
        <item name="android:statusBarColor">#F5F3EE</item>
        <item name="android:windowLightStatusBar">true</item>
        <item name="android:navigationBarColor">#FFFFFF</item>
        <item name="android:windowLightNavigationBar">true</item>
    </style>

    <style name="AppTheme.NoActionBarLaunch" parent="Theme.SplashScreen">
        <item name="android:windowBackground">#F5F3EE</item>
        <item name="android:background">#F5F3EE</item>
        <item name="windowSplashScreenBackground">#F5F3EE</item>
        <item name="windowSplashScreenAnimatedIcon">@drawable/ic_splash_jee</item>
        <item name="postSplashScreenTheme">@style/AppTheme.NoActionBar</item>
        <item name="android:statusBarColor">#F5F3EE</item>
        <item name="android:windowLightStatusBar">true</item>
        <item name="android:navigationBarColor">#FFFFFF</item>
        <item name="android:windowLightNavigationBar">true</item>
    </style>
</resources>
`;
  fs.writeFileSync(stylesPath, lightStylesXml, 'utf8');
  console.log('Patched res/values/styles.xml with warm-paper #F5F3EE splash and JEE icon.');
} else {
  console.warn(`styles.xml not found at ${stylesPath}`);
}
