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
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Color;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.provider.Settings;
import android.util.Base64;
import android.util.Base64InputStream;
import android.view.View;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import android.widget.Toast;
import androidx.activity.OnBackPressedCallback;
import androidx.core.app.ActivityCompat;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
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
    private static final String APP_ROOT_FOLDER = "jee cbt";
    private static final String SUBFOLDER_BACKUP = "backup";
    private static final String SUBFOLDER_EXPORTS_TEST_RESULTS = "exports/test results";
    private static final String SUBFOLDER_EXPORTS_OTHERS = "exports/others";

    private static final String CHANNEL_BACKUP = "jee_cbt_backup";
    private static final String CHANNEL_UPDATES = "jee_cbt_updates";
    private static final String CHANNEL_REMINDERS = "jee_cbt_reminders";
    private static final String CHANNEL_ALERTS = "jee_cbt_alerts";

    private static final int REQ_STORAGE_PERMISSION = 4101;
    private static final int REQ_NOTIFICATION_PERMISSION = 4102;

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

        // Ensure notification channels exist on Android 8+
        createNotificationChannels();

        // Pre-create Internal storage/jee cbt/{backup,exports/test results,exports/others} if permitted
        ensureJeeCbtFoldersQuietly();

        // Enable edge-to-edge layout into display cutouts with sticky immersive transient system bars
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            WindowManager.LayoutParams layoutParams = getWindow().getAttributes();
            layoutParams.layoutInDisplayCutoutMode =
                WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            getWindow().setAttributes(layoutParams);
        }
        applyTransparentSystemBars();
        applyImmersiveSystemBars();

        // Keep content clear of display cutouts and the IME (soft keyboard) without adding
        // permanent padding for hidden status/navigation bars (or shifting when transiently swiped).
        // Subtract any offset already applied by the window (e.g. adjustResize on pre-API 35)
        // to avoid double padding.
        View contentView = findViewById(android.R.id.content);
        if (contentView != null) {
            contentView.setBackgroundColor(isSystemNightMode() ? 0xFF0F172A : 0xFFF5F3EE);
            final View decorView = getWindow().getDecorView();
            ViewCompat.setOnApplyWindowInsetsListener(contentView, (v, windowInsets) -> {
                Insets cutout = windowInsets.getInsets(WindowInsetsCompat.Type.displayCutout());
                Insets ime = windowInsets.getInsets(WindowInsetsCompat.Type.ime());

                int targetLeft = cutout.left;
                int targetTop = cutout.top;
                int targetRight = cutout.right;
                int targetBottom = Math.max(cutout.bottom, ime.bottom);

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
                }

                v.setPadding(targetLeft, targetTop, targetRight, targetBottom);
                return WindowInsetsCompat.CONSUMED;
            });
            ViewCompat.requestApplyInsets(contentView);
        }

        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView != null) {
            AndroidDownloaderBridge downloader = new AndroidDownloaderBridge();
            AndroidNotificationsBridge notifications = new AndroidNotificationsBridge();
            webView.addJavascriptInterface(downloader, "JeeCbtAndroidDownloader");
            webView.addJavascriptInterface(notifications, "JeeCbtAndroidNotifications");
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
                            String subfolder = inferSubfolderForFilename(fileName, resolvedMime);
                            if (encodedAsBase64) {
                                downloader.saveBase64FileToFolder(fileName, resolvedMime, rawBody, subfolder, false);
                            } else {
                                byte[] decoded = decodePercentEncodedToBytes(rawBody);
                                downloader.saveBytesToFolder(fileName, resolvedMime, decoded, subfolder, false);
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

    @Override
    public void onResume() {
        super.onResume();
        applyImmersiveSystemBars();
        ensureJeeCbtFoldersQuietly();
        notifyWebPermissionsChanged();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            applyImmersiveSystemBars();
        }
    }

    private boolean isSystemNightMode() {
        return (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK)
            == Configuration.UI_MODE_NIGHT_YES;
    }

    @SuppressWarnings("deprecation")
    private void applyTransparentSystemBars() {
        getWindow().setStatusBarColor(Color.TRANSPARENT);
        getWindow().setNavigationBarColor(Color.TRANSPARENT);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            getWindow().setStatusBarContrastEnforced(false);
            getWindow().setNavigationBarContrastEnforced(false);
        }
    }

    private void applyImmersiveSystemBars() {
        WindowInsetsControllerCompat controller =
            WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        if (controller != null) {
            boolean isNightMode = isSystemNightMode();
            controller.setAppearanceLightStatusBars(!isNightMode);
            controller.setAppearanceLightNavigationBars(!isNightMode);
            controller.setSystemBarsBehavior(
                WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            );
            controller.hide(WindowInsetsCompat.Type.systemBars());
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQ_STORAGE_PERMISSION) {
            ensureJeeCbtFoldersQuietly();
            notifyWebPermissionsChanged();
        } else if (requestCode == REQ_NOTIFICATION_PERMISSION) {
            notifyWebPermissionsChanged();
        }
    }

    private void notifyWebPermissionsChanged() {
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView == null) return;
        webView.post(() -> webView.evaluateJavascript(
            "window.dispatchEvent(new Event('jee-cbt-native-permissions-changed'));",
            null
        ));
    }

    private void createNotificationChannels() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (nm == null) return;

        NotificationChannel backup = new NotificationChannel(
            CHANNEL_BACKUP,
            "Backups & Storage",
            NotificationManager.IMPORTANCE_LOW
        );
        backup.setDescription("Daily local backup status and storage access notices.");

        NotificationChannel updates = new NotificationChannel(
            CHANNEL_UPDATES,
            "App & PYQ Updates",
            NotificationManager.IMPORTANCE_DEFAULT
        );
        updates.setDescription("New official PYQ papers, developer announcements, and APK updates.");

        NotificationChannel reminders = new NotificationChannel(
            CHANNEL_REMINDERS,
            "Study Reminders",
            NotificationManager.IMPORTANCE_DEFAULT
        );
        reminders.setDescription("Mistake Notebook revision reminders.");

        NotificationChannel alerts = new NotificationChannel(
            CHANNEL_ALERTS,
            "Important Alerts",
            NotificationManager.IMPORTANCE_HIGH
        );
        alerts.setDescription("Critical exam save or sync alerts.");

        nm.createNotificationChannel(backup);
        nm.createNotificationChannel(updates);
        nm.createNotificationChannel(reminders);
        nm.createNotificationChannel(alerts);
    }

    private boolean isAllFilesAccessGranted() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            return Environment.isExternalStorageManager();
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            return ContextCompat.checkSelfPermission(
                this,
                Manifest.permission.WRITE_EXTERNAL_STORAGE
            ) == PackageManager.PERMISSION_GRANTED;
        }
        return true;
    }

    @SuppressWarnings("deprecation")
    private File getAppRootDir() {
        return new File(Environment.getExternalStorageDirectory(), APP_ROOT_FOLDER);
    }

    private void ensureJeeCbtFoldersQuietly() {
        if (!isAllFilesAccessGranted()) return;
        try {
            File root = getAppRootDir();
            String[] folders = new String[]{
                SUBFOLDER_BACKUP,
                SUBFOLDER_EXPORTS_TEST_RESULTS,
                SUBFOLDER_EXPORTS_OTHERS
            };
            for (String rel : folders) {
                File dir = new File(root, rel);
                if (!dir.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    dir.mkdirs();
                }
            }
        } catch (Throwable ignored) {
            // Non-fatal during startup
        }
    }

    private boolean isNotificationPermissionGranted() {
        NotificationManagerCompat nmc = NotificationManagerCompat.from(this);
        if (!nmc.areNotificationsEnabled()) {
            return false;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            return ContextCompat.checkSelfPermission(
                this,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED;
        }
        return true;
    }

    private static String normalizeSubfolder(String raw) {
        if (raw == null) return SUBFOLDER_EXPORTS_OTHERS;
        String cleaned = raw.trim().replace('\\\\', '/').toLowerCase(Locale.ROOT);
        while (cleaned.startsWith("/")) cleaned = cleaned.substring(1);
        while (cleaned.endsWith("/")) cleaned = cleaned.substring(0, cleaned.length() - 1);
        if (cleaned.equals(SUBFOLDER_BACKUP)) return SUBFOLDER_BACKUP;
        if (cleaned.equals(SUBFOLDER_EXPORTS_TEST_RESULTS)) return SUBFOLDER_EXPORTS_TEST_RESULTS;
        if (cleaned.equals(SUBFOLDER_EXPORTS_OTHERS)) return SUBFOLDER_EXPORTS_OTHERS;
        return SUBFOLDER_EXPORTS_OTHERS;
    }

    private static String inferSubfolderForFilename(String fileName, String mimeType) {
        String lowerName = fileName == null ? "" : fileName.toLowerCase(Locale.ROOT);
        String lowerMime = normalizeMimeType(mimeType).toLowerCase(Locale.ROOT);
        if (
            lowerName.startsWith("result_") ||
            lowerName.startsWith("jee_scorecard_") ||
            lowerName.startsWith("unsavedattempt_") ||
            lowerMime.contains("pdf") ||
            lowerName.endsWith(".pdf")
        ) {
            return SUBFOLDER_EXPORTS_TEST_RESULTS;
        }
        return SUBFOLDER_EXPORTS_OTHERS;
    }

    private static String sanitizeChannelId(String raw) {
        if (CHANNEL_BACKUP.equals(raw)) return CHANNEL_BACKUP;
        if (CHANNEL_UPDATES.equals(raw)) return CHANNEL_UPDATES;
        if (CHANNEL_REMINDERS.equals(raw)) return CHANNEL_REMINDERS;
        if (CHANNEL_ALERTS.equals(raw)) return CHANNEL_ALERTS;
        return CHANNEL_UPDATES;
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
        @JavascriptInterface
        public boolean hasAllFilesAccess() {
            return isAllFilesAccessGranted();
        }

        @JavascriptInterface
        public void requestAllFilesAccess() {
            runOnUiThread(() -> {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    try {
                        Intent intent = new Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION);
                        intent.setData(Uri.parse("package:" + getPackageName()));
                        startActivity(intent);
                    } catch (Throwable ignored) {
                        try {
                            Intent fallback = new Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION);
                            startActivity(fallback);
                        } catch (Throwable e) {
                            Toast.makeText(
                                MainActivity.this,
                                "Open Settings → Apps → JEE Main CBT → Permissions to grant storage access.",
                                Toast.LENGTH_LONG
                            ).show();
                        }
                    }
                } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    ActivityCompat.requestPermissions(
                        MainActivity.this,
                        new String[]{
                            Manifest.permission.WRITE_EXTERNAL_STORAGE,
                            Manifest.permission.READ_EXTERNAL_STORAGE
                        },
                        REQ_STORAGE_PERMISSION
                    );
                }
            });
        }

        @JavascriptInterface
        public String getStoragePaths() {
            return "Internal storage/" + APP_ROOT_FOLDER;
        }

        @SuppressWarnings("deprecation")
        private String writeStreamToFolder(
            String safeName,
            String mimeType,
            String rawSubfolder,
            boolean overwrite,
            StreamWriter writer
        ) {
            String subfolder = normalizeSubfolder(rawSubfolder);
            String displayFolder = "Internal storage/" + APP_ROOT_FOLDER + "/" + subfolder;
            try {
                if (isAllFilesAccessGranted()) {
                    File targetDir = new File(getAppRootDir(), subfolder);
                    if (!targetDir.exists() && !targetDir.mkdirs()) {
                        throw new Exception("Could not create folder: " + displayFolder);
                    }
                    File outFile = new File(targetDir, safeName);
                    if (overwrite) {
                        File tmpFile = new File(targetDir, safeName + ".tmp");
                        try (FileOutputStream fos = new FileOutputStream(tmpFile, false)) {
                            writer.writeTo(fos);
                            fos.flush();
                        } catch (Throwable writeErr) {
                            //noinspection ResultOfMethodCallIgnored
                            tmpFile.delete();
                            throw writeErr;
                        }
                        if (!tmpFile.renameTo(outFile)) {
                            if (outFile.exists() && !outFile.delete()) {
                                //noinspection ResultOfMethodCallIgnored
                                tmpFile.delete();
                                throw new Exception("Could not replace existing backup file.");
                            }
                            if (!tmpFile.renameTo(outFile)) {
                                //noinspection ResultOfMethodCallIgnored
                                tmpFile.delete();
                                throw new Exception("Could not finalize backup file.");
                            }
                        }
                    } else {
                        try (FileOutputStream fos = new FileOutputStream(outFile, false)) {
                            writer.writeTo(fos);
                            fos.flush();
                        } catch (Throwable writeErr) {
                            //noinspection ResultOfMethodCallIgnored
                            outFile.delete();
                            throw writeErr;
                        }
                    }
                    MediaScannerConnection.scanFile(
                        MainActivity.this,
                        new String[]{outFile.getAbsolutePath()},
                        new String[]{mimeType},
                        null
                    );
                    if (!overwrite) {
                        runOnUiThread(() ->
                            Toast.makeText(
                                MainActivity.this,
                                "Saved " + safeName + " to " + displayFolder,
                                Toast.LENGTH_LONG
                            ).show()
                        );
                    }
                    return "ok:" + displayFolder + "/" + safeName;
                }

                // Missing All Files Access permission
                if (overwrite) {
                    return "needs_permission:Grant All files access to save daily backups to " + displayFolder;
                }

                // Graceful fallback for manual exports when permission isn't granted yet
                String fallbackLocation;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    ContentResolver resolver = getContentResolver();
                    String relativePath = Environment.DIRECTORY_DOWNLOADS + "/" + APP_ROOT_FOLDER + "/" + subfolder;
                    ContentValues values = new ContentValues();
                    values.put(MediaStore.Downloads.DISPLAY_NAME, safeName);
                    values.put(MediaStore.Downloads.MIME_TYPE, mimeType);
                    values.put(MediaStore.Downloads.RELATIVE_PATH, relativePath);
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
                    fallbackLocation = "Downloads/" + APP_ROOT_FOLDER + "/" + subfolder;
                } else {
                    File dir = getExternalFilesDir(APP_ROOT_FOLDER + "/" + subfolder);
                    if (dir == null) {
                        dir = new File(getFilesDir(), APP_ROOT_FOLDER + "/" + subfolder);
                    }
                    if (!dir.exists() && !dir.mkdirs()) {
                        throw new Exception("Could not create fallback folder.");
                    }
                    File outFile = new File(dir, safeName);
                    try (FileOutputStream fos = new FileOutputStream(outFile, false)) {
                        writer.writeTo(fos);
                        fos.flush();
                    } catch (Throwable writeErr) {
                        //noinspection ResultOfMethodCallIgnored
                        outFile.delete();
                        throw writeErr;
                    }
                    fallbackLocation = "app files/" + APP_ROOT_FOLDER + "/" + subfolder;
                }

                final String locLabel = fallbackLocation;
                runOnUiThread(() ->
                    Toast.makeText(
                        MainActivity.this,
                        "Saved " + safeName + " to " + locLabel + " (grant Storage Access in Profile for Internal storage/jee cbt)",
                        Toast.LENGTH_LONG
                    ).show()
                );
                return "ok:" + locLabel + "/" + safeName;
            } catch (OutOfMemoryError oom) {
                String msg = "File is too large to save on this device.";
                if (!overwrite) {
                    runOnUiThread(() ->
                        Toast.makeText(MainActivity.this, "Save failed: " + msg, Toast.LENGTH_LONG).show()
                    );
                }
                return "error:" + msg;
            } catch (Throwable e) {
                String msg = e.getMessage() != null ? e.getMessage() : "File save failed";
                if (!overwrite) {
                    runOnUiThread(() ->
                        Toast.makeText(MainActivity.this, "Save failed: " + msg, Toast.LENGTH_LONG).show()
                    );
                }
                return "error:" + msg;
            }
        }

        String saveBytesToFolder(String rawFilename, String rawMimeType, byte[] data, String rawSubfolder, boolean overwrite) {
            String safeName = sanitizeFileName(rawFilename);
            String mimeType = normalizeMimeType(rawMimeType);
            return writeStreamToFolder(safeName, mimeType, rawSubfolder, overwrite, out -> {
                if (data != null && data.length > 0) {
                    out.write(data);
                }
            });
        }

        @JavascriptInterface
        public String saveBase64File(String rawFilename, String rawMimeType, String base64Data) {
            String subfolder = inferSubfolderForFilename(rawFilename, rawMimeType);
            return saveBase64FileToFolder(rawFilename, rawMimeType, base64Data, subfolder, false);
        }

        @JavascriptInterface
        public String saveBase64FileToFolder(
            String rawFilename,
            String rawMimeType,
            String base64Data,
            String rawSubfolder,
            boolean overwrite
        ) {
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
            return writeStreamToFolder(safeName, mimeType, rawSubfolder, overwrite, out -> {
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

    private class AndroidNotificationsBridge {
        @JavascriptInterface
        public boolean hasNotificationPermission() {
            return isNotificationPermissionGranted();
        }

        @JavascriptInterface
        public void requestNotificationPermission() {
            runOnUiThread(() -> {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    if (ContextCompat.checkSelfPermission(
                        MainActivity.this,
                        Manifest.permission.POST_NOTIFICATIONS
                    ) != PackageManager.PERMISSION_GRANTED) {
                        ActivityCompat.requestPermissions(
                            MainActivity.this,
                            new String[]{Manifest.permission.POST_NOTIFICATIONS},
                            REQ_NOTIFICATION_PERMISSION
                        );
                        return;
                    }
                }
                if (!NotificationManagerCompat.from(MainActivity.this).areNotificationsEnabled()) {
                    openNotificationSettings();
                }
            });
        }

        @JavascriptInterface
        public void openNotificationSettings() {
            runOnUiThread(() -> {
                try {
                    Intent intent = new Intent();
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        intent.setAction(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
                        intent.putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName());
                    } else {
                        intent.setAction(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                        intent.setData(Uri.parse("package:" + getPackageName()));
                    }
                    startActivity(intent);
                } catch (Throwable e) {
                    Toast.makeText(MainActivity.this, "Open Settings → Apps → JEE Main CBT → Notifications.", Toast.LENGTH_LONG).show();
                }
            });
        }

        @JavascriptInterface
        public boolean showNotification(int id, String rawChannelId, String rawTitle, String rawBody) {
            if (!isNotificationPermissionGranted()) {
                return false;
            }
            String channelId = sanitizeChannelId(rawChannelId);
            String title = rawTitle == null || rawTitle.trim().isEmpty() ? "JEE Main CBT" : rawTitle.trim();
            String body = rawBody == null ? "" : rawBody.trim();
            try {
                Intent launchIntent = new Intent(MainActivity.this, MainActivity.class);
                launchIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
                int pendingFlags = PendingIntent.FLAG_UPDATE_CURRENT;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    pendingFlags |= PendingIntent.FLAG_IMMUTABLE;
                }
                PendingIntent pendingIntent = PendingIntent.getActivity(
                    MainActivity.this,
                    id,
                    launchIntent,
                    pendingFlags
                );
                int priority = CHANNEL_ALERTS.equals(channelId)
                    ? NotificationCompat.PRIORITY_HIGH
                    : CHANNEL_BACKUP.equals(channelId)
                        ? NotificationCompat.PRIORITY_LOW
                        : NotificationCompat.PRIORITY_DEFAULT;

                NotificationCompat.Builder builder = new NotificationCompat.Builder(MainActivity.this, channelId)
                    .setSmallIcon(getApplicationInfo().icon)
                    .setContentTitle(title)
                    .setContentText(body)
                    .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
                    .setPriority(priority)
                    .setAutoCancel(true)
                    .setContentIntent(pendingIntent);

                NotificationManagerCompat.from(MainActivity.this).notify(id, builder.build());
                return true;
            } catch (Throwable ignored) {
                return false;
            }
        }
    }
}
`;
  fs.writeFileSync(mainActivityPath, newMainActivity, 'utf8');
  console.log('Patched MainActivity.java with FLAG_KEEP_SCREEN_ON, sticky immersive fullscreen bars, cutout+IME WindowInsets, Back handler, Internal storage/jee cbt bridge, and notification bridge.');
} else {
  console.warn(`MainActivity.java not found at ${mainActivityPath}`);
}

// 2. Patch AndroidManifest.xml: add storage & notification permissions + requestLegacyExternalStorage
const manifestPath = path.join('android', 'app', 'src', 'main', 'AndroidManifest.xml');
if (fs.existsSync(manifestPath)) {
  let manifest = fs.readFileSync(manifestPath, 'utf8');

  const permissionsToEnsure = [
    '<uses-permission android:name="android.permission.MANAGE_EXTERNAL_STORAGE" />',
    '<uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" android:maxSdkVersion="29" />',
    '<uses-permission android:name="android.permission.READ_EXTERNAL_STORAGE" android:maxSdkVersion="32" />',
    '<uses-permission android:name="android.permission.POST_NOTIFICATIONS" />',
  ];

  const missingPerms = permissionsToEnsure.filter((line) => {
    const match = line.match(/android:name="([^"]+)"/);
    return match && !manifest.includes(match[1]);
  });

  if (missingPerms.length > 0) {
    manifest = manifest.replace(
      /<application\b/,
      `${missingPerms.map((p) => `    ${p}`).join('\n')}\n\n    <application`
    );
  }

  if (!manifest.includes('android:requestLegacyExternalStorage')) {
    manifest = manifest.replace(
      /<application\b/,
      '<application\n        android:requestLegacyExternalStorage="true"'
    );
  }

  fs.writeFileSync(manifestPath, manifest, 'utf8');
  console.log('Patched AndroidManifest.xml with MANAGE_EXTERNAL_STORAGE, legacy storage permissions, and POST_NOTIFICATIONS.');
} else {
  console.warn(`AndroidManifest.xml not found at ${manifestPath}`);
}

// 3. Patch res/values/styles.xml: warm-paper windowBackground + transparent system bars for sticky immersive mode
const stylesPath = path.join('android', 'app', 'src', 'main', 'res', 'values', 'styles.xml');
if (fs.existsSync(stylesPath)) {
  const lightStylesXml = `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <style name="AppTheme" parent="Theme.AppCompat.Light.DarkActionBar">
        <item name="colorPrimary">#1E3A8A</item>
        <item name="colorPrimaryDark">#F5F3EE</item>
        <item name="colorAccent">#2563EB</item>
        <item name="android:windowBackground">#F5F3EE</item>
        <item name="android:statusBarColor">@android:color/transparent</item>
        <item name="android:windowLightStatusBar">true</item>
        <item name="android:navigationBarColor">@android:color/transparent</item>
        <item name="android:windowLightNavigationBar">true</item>
    </style>

    <style name="AppTheme.NoActionBar" parent="Theme.AppCompat.Light.NoActionBar">
        <item name="windowActionBar">false</item>
        <item name="windowNoTitle">true</item>
        <item name="android:windowBackground">#F5F3EE</item>
        <item name="android:background">#F5F3EE</item>
        <item name="android:statusBarColor">@android:color/transparent</item>
        <item name="android:windowLightStatusBar">true</item>
        <item name="android:navigationBarColor">@android:color/transparent</item>
        <item name="android:windowLightNavigationBar">true</item>
    </style>

    <style name="AppTheme.NoActionBarLaunch" parent="Theme.SplashScreen">
        <item name="android:windowBackground">#F5F3EE</item>
        <item name="android:background">#F5F3EE</item>
        <item name="windowSplashScreenBackground">#F5F3EE</item>
        <item name="windowSplashScreenAnimatedIcon">@drawable/ic_splash_jee</item>
        <item name="postSplashScreenTheme">@style/AppTheme.NoActionBar</item>
        <item name="android:statusBarColor">@android:color/transparent</item>
        <item name="android:windowLightStatusBar">true</item>
        <item name="android:navigationBarColor">@android:color/transparent</item>
        <item name="android:windowLightNavigationBar">true</item>
    </style>
</resources>
`;
  fs.writeFileSync(stylesPath, lightStylesXml, 'utf8');
  console.log('Patched res/values/styles.xml with warm-paper #F5F3EE splash, transparent system bars, and JEE icon.');
} else {
  console.warn(`styles.xml not found at ${stylesPath}`);
}
