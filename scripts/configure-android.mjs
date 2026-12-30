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

import android.Manifest;
import android.annotation.SuppressLint;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.util.Base64InputStream;
import android.view.View;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import android.widget.Toast;
import androidx.activity.OnBackPressedCallback;
import androidx.core.content.ContextCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    private static final Pattern CONTENT_DISP_FILENAME_STAR = Pattern.compile(
        "(?i)(?:^|;)\\\\s*filename\\\\*\\\\s*=\\\\s*[^']*'[^']*'\\"?([^;\\"\\\\r\\\\n]+)\\"?"
    );
    private static final Pattern CONTENT_DISP_FILENAME_QUOTED = Pattern.compile(
        "(?i)(?:^|;)\\\\s*filename\\\\s*=\\\\s*\\"((?:[^\\"\\\\\\\\]|\\\\\\\\.)*)\\""
    );
    private static final Pattern CONTENT_DISP_FILENAME_UNQUOTED = Pattern.compile(
        "(?i)(?:^|;)\\\\s*filename\\\\s*=\\\\s*([^;\\\\r\\\\n]+)"
    );

    @FunctionalInterface
    private interface StreamWriter {
        void writeTo(OutputStream out) throws Exception;
    }

    private static final class AsciiStringInputStream extends InputStream {
        private final String source;
        private int pos;
        private final int end;

        AsciiStringInputStream(String source, int start, int end) {
            this.source = source;
            this.pos = start;
            this.end = end;
        }

        @Override
        public int read() {
            while (pos < end) {
                char c = source.charAt(pos++);
                if (!Character.isWhitespace(c)) {
                    return c > 0x7F ? '?' : c;
                }
            }
            return -1;
        }

        @Override
        public int read(byte[] b, int off, int len) {
            if (len <= 0) return 0;
            if (pos >= end) return -1;
            int count = 0;
            while (count < len && pos < end) {
                char c = source.charAt(pos++);
                if (!Character.isWhitespace(c)) {
                    b[off + count++] = (byte) (c > 0x7F ? '?' : c);
                }
            }
            return count > 0 ? count : -1;
        }
    }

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

        // Apply system bar, display cutout, and IME (soft keyboard) insets natively
        // while subtracting any offset already applied by the window (e.g. StatusBar.overlaysWebView: false
        // or adjustResize on pre-API 35) to avoid double padding.
        View contentView = findViewById(android.R.id.content);
        if (contentView != null) {
            contentView.setBackgroundColor(0xFFF5F3EE);
            final View decorView = getWindow().getDecorView();
            ViewCompat.setOnApplyWindowInsetsListener(contentView, (v, windowInsets) -> {
                Insets bars = windowInsets.getInsets(
                    WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
                );
                Insets ime = windowInsets.getInsets(WindowInsetsCompat.Type.ime());

                int targetLeft = bars.left;
                int targetTop = bars.top;
                int targetRight = bars.right;
                int targetBottom = Math.max(bars.bottom, ime.bottom);

                if (v.isLaidOut() && decorView.isLaidOut() && v.getHeight() > 0 && decorView.getHeight() > 0) {
                    int[] contentLoc = new int[2];
                    int[] decorLoc = new int[2];
                    v.getLocationOnScreen(contentLoc);
                    decorView.getLocationOnScreen(decorLoc);

                    int alreadyLeft = Math.max(0, contentLoc[0] - decorLoc[0]);
                    int alreadyTop = Math.max(0, contentLoc[1] - decorLoc[1]);
                    int alreadyRight = Math.max(0, (decorLoc[0] + decorView.getWidth()) - (contentLoc[0] + v.getWidth()));
                    int alreadyBottom = Math.max(0, (decorLoc[1] + decorView.getHeight()) - (contentLoc[1] + v.getHeight()));

                    targetLeft = Math.max(0, targetLeft - alreadyLeft);
                    targetTop = Math.max(0, targetTop - alreadyTop);
                    targetRight = Math.max(0, targetRight - alreadyRight);
                    targetBottom = Math.max(0, targetBottom - alreadyBottom);
                } else if (Build.VERSION.SDK_INT < 35) {
                    // On API <= 34, wait for first layout before applying top padding so
                    // StatusBar.overlaysWebView: false cannot cause a double top inset flash.
                    targetTop = 0;
                    v.post(() -> ViewCompat.requestApplyInsets(v));
                }

                v.setPadding(targetLeft, targetTop, targetRight, targetBottom);
                return WindowInsetsCompat.CONSUMED;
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
                        final String header = url.substring(0, commaIdx);
                        final String rawBody = url.substring(commaIdx + 1);
                        final String meta = header.length() > 5 ? header.substring(5) : "";
                        final String[] metaParts = meta.split(";");
                        String parsedMime = normalizeMimeType(mimetype);
                        boolean isBase64 = false;
                        for (int i = 0; i < metaParts.length; i++) {
                            String part = metaParts[i].trim();
                            if (i == 0 && !part.isEmpty() && !part.equalsIgnoreCase("base64")) {
                                parsedMime = part;
                            } else if (part.equalsIgnoreCase("base64")) {
                                isBase64 = true;
                            }
                        }
                        final String resolvedMime = normalizeMimeType(parsedMime);
                        final boolean encodedAsBase64 = isBase64;
                        final String defaultName = "jee-cbt-download" + extensionForMime(resolvedMime);
                        final String fileName = parseContentDispositionFilename(contentDisposition, defaultName);
                        new Thread(() -> {
                            if (encodedAsBase64) {
                                downloader.saveBase64File(fileName, resolvedMime, rawBody);
                            } else {
                                byte[] decoded = decodePercentEncodedToBytes(rawBody);
                                downloader.saveBytes(fileName, resolvedMime, decoded);
                            }
                        }, "jee-cbt-data-download").start();
                    }
                    return;
                }
                if (url.startsWith("blob:")) {
                    String safeUrl = JSONObject.quote(url);
                    String safeMime = JSONObject.quote(normalizeMimeType(mimetype));
                    String dispositionName = parseContentDispositionFilename(contentDisposition, "");
                    String safeDispositionName = JSONObject.quote(dispositionName);
                    String js =
                        "(function(){" +
                        "var notifyErr=function(err){" +
                        "var msg=(err&&err.message)?String(err.message):String(err||'Could not download file.');" +
                        "if(window.console&&console.error){console.error('Blob download failed:',msg);}" +
                        "if(window.JeeCbtAndroidDownloader&&window.JeeCbtAndroidDownloader.reportDownloadError){" +
                        "window.JeeCbtAndroidDownloader.reportDownloadError(msg);}" +
                        "};" +
                        "fetch(" + safeUrl + ").then(function(r){" +
                        "if(!r.ok){throw new Error('HTTP '+r.status);}return r.blob();" +
                        "}).then(function(b){" +
                        "var fr=new FileReader();var failed=false;" +
                        "fr.onerror=function(){failed=true;notifyErr(fr.error||'Could not read file data.');};" +
                        "fr.onabort=function(){failed=true;notifyErr('Download aborted.');};" +
                        "fr.onloadend=function(){" +
                        "if(failed){return;}" +
                        "var res=typeof fr.result==='string'?fr.result:'';" +
                        "if(!res){notifyErr('Empty file data.');return;}" +
                        "var idx=res.indexOf(',');var b64=idx>=0?res.slice(idx+1):res;" +
                        "var mime=(b.type||" + safeMime + "||'application/octet-stream').split(';')[0].trim().toLowerCase();" +
                        "var ext='';" +
                        "if(mime.indexOf('pdf')>=0)ext='.pdf';" +
                        "else if(mime.indexOf('png')>=0)ext='.png';" +
                        "else if(mime.indexOf('jpeg')>=0||mime.indexOf('jpg')>=0)ext='.jpg';" +
                        "else if(mime.indexOf('webp')>=0)ext='.webp';" +
                        "else if(mime.indexOf('svg')>=0)ext='.svg';" +
                        "else if(mime.indexOf('gif')>=0)ext='.gif';" +
                        "else if(mime.indexOf('json')>=0)ext='.json';" +
                        "else if(mime.indexOf('csv')>=0)ext='.csv';" +
                        "else if(mime.indexOf('html')>=0)ext='.html';" +
                        "else if(mime.indexOf('xml')>=0)ext='.xml';" +
                        "else if(mime.indexOf('markdown')>=0)ext='.md';" +
                        "else if(mime.indexOf('text/plain')>=0)ext='.txt';" +
                        "else if(mime.indexOf('zip')>=0)ext='.zip';" +
                        "var name=" + safeDispositionName + "||('jee-cbt-download'+ext);" +
                        "if(window.JeeCbtAndroidDownloader&&window.JeeCbtAndroidDownloader.saveBase64File){" +
                        "window.JeeCbtAndroidDownloader.saveBase64File(name,mime||'application/octet-stream',b64);}" +
                        "};fr.readAsDataURL(b);" +
                        "}).catch(notifyErr);" +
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

    private static String normalizeMimeType(String rawMimeType) {
        if (rawMimeType == null) return "application/octet-stream";
        String trimmed = rawMimeType.trim();
        int semiIdx = trimmed.indexOf(';');
        if (semiIdx >= 0) {
            trimmed = trimmed.substring(0, semiIdx).trim();
        }
        return trimmed.isEmpty() ? "application/octet-stream" : trimmed;
    }

    private static String extensionForMime(String mimeType) {
        String mime = normalizeMimeType(mimeType).toLowerCase(Locale.ROOT);
        if (mime.contains("pdf")) return ".pdf";
        if (mime.contains("png")) return ".png";
        if (mime.contains("jpeg") || mime.contains("jpg")) return ".jpg";
        if (mime.contains("webp")) return ".webp";
        if (mime.contains("svg")) return ".svg";
        if (mime.contains("gif")) return ".gif";
        if (mime.contains("json")) return ".json";
        if (mime.contains("csv")) return ".csv";
        if (mime.contains("html")) return ".html";
        if (mime.contains("xml")) return ".xml";
        if (mime.contains("markdown")) return ".md";
        if (mime.contains("text/plain")) return ".txt";
        if (mime.contains("zip")) return ".zip";
        return "";
    }

    private static byte[] decodePercentEncodedToBytes(String input) {
        if (input == null || input.isEmpty()) {
            return new byte[0];
        }
        ByteArrayOutputStream out = new ByteArrayOutputStream(input.length());
        int len = input.length();
        for (int i = 0; i < len; i++) {
            char c = input.charAt(i);
            if (c == '%' && i + 2 < len) {
                int hi = Character.digit(input.charAt(i + 1), 16);
                int lo = Character.digit(input.charAt(i + 2), 16);
                if (hi >= 0 && lo >= 0) {
                    out.write((hi << 4) + lo);
                    i += 2;
                    continue;
                }
            }
            int codePoint = Character.codePointAt(input, i);
            if (Character.isSupplementaryCodePoint(codePoint)) {
                i++;
            }
            byte[] utf8 = new String(Character.toChars(codePoint)).getBytes(StandardCharsets.UTF_8);
            out.write(utf8, 0, utf8.length);
        }
        return out.toByteArray();
    }

    private static String parseContentDispositionFilename(String contentDisposition, String fallback) {
        if (contentDisposition == null || contentDisposition.trim().isEmpty()) {
            return fallback;
        }
        Matcher starMatcher = CONTENT_DISP_FILENAME_STAR.matcher(contentDisposition);
        if (starMatcher.find()) {
            String raw = starMatcher.group(1);
            if (raw != null) {
                String decoded = new String(decodePercentEncodedToBytes(raw.trim()), StandardCharsets.UTF_8).trim();
                if (!decoded.isEmpty()) {
                    return decoded;
                }
            }
        }
        Matcher quotedMatcher = CONTENT_DISP_FILENAME_QUOTED.matcher(contentDisposition);
        if (quotedMatcher.find()) {
            String raw = quotedMatcher.group(1);
            if (raw != null) {
                String unescaped = raw.replaceAll("\\\\\\\\(.)", "$1").trim();
                if (!unescaped.isEmpty()) {
                    return unescaped;
                }
            }
        }
        Matcher unquotedMatcher = CONTENT_DISP_FILENAME_UNQUOTED.matcher(contentDisposition);
        if (unquotedMatcher.find()) {
            String raw = unquotedMatcher.group(1);
            if (raw != null) {
                String trimmed = raw.trim();
                if (!trimmed.isEmpty()) {
                    return trimmed;
                }
            }
        }
        return fallback;
    }

    private class AndroidDownloaderBridge {
        @SuppressWarnings("deprecation")
        private String writeStreamToDownloads(String safeName, String mimeType, StreamWriter writer) {
            try {
                String savedLocation;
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
                        writer.writeTo(out);
                        out.flush();
                    } catch (Throwable writeErr) {
                        resolver.delete(uri, null, null);
                        throw writeErr;
                    }
                    ContentValues done = new ContentValues();
                    done.put(MediaStore.Downloads.IS_PENDING, 0);
                    resolver.update(uri, done, null, null);
                    savedLocation = "Downloads";
                } else {
                    boolean hasWritePerm = ContextCompat.checkSelfPermission(
                        MainActivity.this,
                        Manifest.permission.WRITE_EXTERNAL_STORAGE
                    ) == PackageManager.PERMISSION_GRANTED;
                    File dir = hasWritePerm
                        ? Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
                        : getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
                    savedLocation = hasWritePerm ? "Downloads" : "app files";
                    if (dir == null) {
                        dir = getFilesDir();
                        savedLocation = "app files";
                    }
                    if (!dir.exists() && !dir.mkdirs()) {
                        dir = getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
                        if (dir == null) {
                            dir = getFilesDir();
                        }
                        dir.mkdirs();
                        savedLocation = "app files";
                    }
                    File outFile = new File(dir, safeName);
                    try (FileOutputStream fos = new FileOutputStream(outFile)) {
                        writer.writeTo(fos);
                        fos.flush();
                    } catch (Throwable writeErr) {
                        outFile.delete();
                        throw writeErr;
                    }
                    if ("Downloads".equals(savedLocation)) {
                        MediaScannerConnection.scanFile(
                            MainActivity.this,
                            new String[]{outFile.getAbsolutePath()},
                            new String[]{mimeType},
                            null
                        );
                    }
                }

                final String locationLabel = savedLocation;
                runOnUiThread(() ->
                    Toast.makeText(MainActivity.this, "Saved " + safeName + " to " + locationLabel, Toast.LENGTH_LONG).show()
                );
                return "ok:" + safeName;
            } catch (OutOfMemoryError oom) {
                String msg = "File is too large to save on this device.";
                runOnUiThread(() ->
                    Toast.makeText(MainActivity.this, "Download failed: " + msg, Toast.LENGTH_LONG).show()
                );
                return "error:" + msg;
            } catch (Throwable e) {
                String msg = e.getMessage() != null ? e.getMessage() : "Download failed";
                runOnUiThread(() ->
                    Toast.makeText(MainActivity.this, "Download failed: " + msg, Toast.LENGTH_LONG).show()
                );
                return "error:" + msg;
            }
        }

        String saveBytes(String rawFilename, String rawMimeType, byte[] data) {
            String safeName = sanitizeFileName(rawFilename);
            String mimeType = normalizeMimeType(rawMimeType);
            return writeStreamToDownloads(safeName, mimeType, out -> {
                if (data != null && data.length > 0) {
                    out.write(data);
                }
            });
        }

        @JavascriptInterface
        public String saveBase64File(String rawFilename, String rawMimeType, String base64Data) {
            String safeName = sanitizeFileName(rawFilename);
            String mimeType = normalizeMimeType(rawMimeType);
            final String source = base64Data == null ? "" : base64Data;
            int start = 0;
            int end = source.length();
            while (start < end && Character.isWhitespace(source.charAt(start))) start++;
            while (end > start && Character.isWhitespace(source.charAt(end - 1))) end--;
            if (end - start >= 5 && source.regionMatches(start, "data:", 0, 5)) {
                int commaIdx = source.indexOf(',', start);
                if (commaIdx != -1 && commaIdx < end) {
                    start = commaIdx + 1;
                }
            }
            final int dataStart = start;
            final int dataEnd = end;
            return writeStreamToDownloads(safeName, mimeType, out -> {
                if (dataStart >= dataEnd) {
                    return;
                }
                byte[] buffer = new byte[8192];
                try (Base64InputStream b64In = new Base64InputStream(
                    new AsciiStringInputStream(source, dataStart, dataEnd),
                    Base64.DEFAULT
                )) {
                    int read;
                    while ((read = b64In.read(buffer)) != -1) {
                        out.write(buffer, 0, read);
                    }
                }
            });
        }

        @JavascriptInterface
        public void reportDownloadError(String message) {
            String safeMsg = (message != null && !message.trim().isEmpty())
                ? message.trim()
                : "Could not read download data.";
            if (safeMsg.length() > 200) {
                safeMsg = safeMsg.substring(0, 200);
            }
            final String toastMsg = safeMsg;
            runOnUiThread(() ->
                Toast.makeText(MainActivity.this, "Download failed: " + toastMsg, Toast.LENGTH_LONG).show()
            );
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
  console.log('Patched MainActivity.java with FLAG_KEEP_SCREEN_ON, WindowInsets (incl. IME), Back handler, and native downloader.');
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
