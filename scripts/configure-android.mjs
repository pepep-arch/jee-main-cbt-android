import fs from 'node:fs';
import path from 'node:path';

// 1. Patch MainActivity.java: keep screen awake + apply native system bar & cutout insets (fixes BUG-1)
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

import android.os.Bundle;
import android.view.View;
import android.view.WindowManager;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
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

        // Handle Android hardware/gesture Back button properly across overlays, Chapter Window,
        // Instructions, Review, and Exam screens before falling back to WebView history or minimizing.
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView webView = getBridge() != null ? getBridge().getWebView() : null;
                if (webView == null) {
                    moveTaskToBack(true);
                    return;
                }
                webView.evaluateJavascript(
                    "(function(){ return Boolean(window.__jeeCbtHandleBack && window.__jeeCbtHandleBack()); })()",
                    value -> {
                        if ("true".equals(value)) {
                            return;
                        }
                        if (webView.canGoBack()) {
                            webView.goBack();
                        } else {
                            moveTaskToBack(true);
                        }
                    }
                );
            }
        });
    }
}
`;
  fs.writeFileSync(mainActivityPath, newMainActivity, 'utf8');
  console.log('Patched MainActivity.java with FLAG_KEEP_SCREEN_ON and WindowInsets padding.');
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
