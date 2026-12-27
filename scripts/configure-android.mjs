import fs from 'node:fs';
import path from 'node:path';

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
  let content = fs.readFileSync(mainActivityPath, 'utf8');
  if (!content.includes('FLAG_KEEP_SCREEN_ON')) {
    content = content.replace(
      'package in.jeemaincbt.app;',
      [
        'package in.jeemaincbt.app;',
        '',
        'import android.os.Bundle;',
        'import android.view.WindowManager;',
      ].join('\n')
    );

    content = content.replace(
      'public class MainActivity extends BridgeActivity {}',
      [
        'public class MainActivity extends BridgeActivity {',
        '    @Override',
        '    protected void onCreate(Bundle savedInstanceState) {',
        '        super.onCreate(savedInstanceState);',
        '        // Keep the screen awake during 3-hour mock exams',
        '        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);',
        '    }',
        '}',
      ].join('\n')
    );

    fs.writeFileSync(mainActivityPath, content, 'utf8');
    console.log('Enabled FLAG_KEEP_SCREEN_ON in MainActivity.java');
  } else {
    console.log('FLAG_KEEP_SCREEN_ON already configured.');
  }
} else {
  console.warn(`MainActivity.java not found at ${mainActivityPath}`);
}
