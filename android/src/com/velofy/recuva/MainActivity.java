package com.velofy.recuva;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.Settings;
import android.text.format.Formatter;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.ArrayAdapter;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ListView;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;
import java.io.BufferedReader;
import java.io.File;
import java.io.InputStreamReader;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Recuva for Android. The engine is the same program as on other systems, in a process of its
 * own. This class starts it and shows its pages. The phone's trash needs no engine.
 */
public final class MainActivity extends Activity {
    private static final Pattern TRASHED = Pattern.compile("\\.trashed-(\\d+)-(.+)");
    private static final String STORAGE = Environment.getExternalStorageDirectory().getPath();

    private Process engine;
    private WebView web;
    private boolean home = true;

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        home();
        // For the tests: am start --es open plain
        if ("plain".equals(getIntent().getStringExtra("open"))) start(false);
    }

    private int dp(int n) {
        return Math.round(n * getResources().getDisplayMetrics().density);
    }

    private TextView text(String words, int size, boolean strong) {
        TextView t = new TextView(this);
        t.setText(words);
        t.setTextSize(size);
        t.setAlpha(strong ? 1f : .72f);
        t.setPadding(0, 0, 0, dp(strong ? 4 : 12));
        return t;
    }

    private Button strong(Button b) {
        b.setBackgroundTintList(android.content.res.ColorStateList.valueOf(0xFF1F5EFF));
        b.setTextColor(0xFFFFFFFF);
        return b;
    }

    private void choice(LinearLayout to, String title, String about, String action, Runnable go) {
        TextView name = text(title, 18, true);
        name.setPadding(0, dp(20), 0, dp(4));
        to.addView(name);
        to.addView(text(about, 14, false));
        Button b = new Button(this);
        b.setText(action);
        b.setAllCaps(false);
        b.setMinHeight(dp(48));
        strong(b);
        b.setOnClickListener(v -> go.run());
        to.addView(b);
    }

    private void home() {
        home = true;
        LinearLayout all = new LinearLayout(this);
        all.setOrientation(LinearLayout.VERTICAL);
        all.setPadding(dp(20), dp(12), dp(20), dp(24));
        all.addView(text("Recuva only reads what it scans. Recovered files go to a folder that you choose.", 15, false));
        choice(all, "The trash", "Photos and videos that you deleted stay hidden on the phone for about 30 days. This finds the ones in Android\u2019s own trash, whichever app put them there.",
            "Look in the trash", () -> { if (allowed()) trash(); });
        choice(all, "A disk image", "A copy of a disk, a memory card or another phone, saved as a file.",
            "Open a disk image", () -> { if (allowed()) start(false); });
        choice(all, "A memory card, a USB drive or this phone", "A deep scan reads the storage itself. Android allows that only on a rooted phone. "
            + "Without root, put the card or drive into a computer and use Recuva there. The phone\u2019s own storage is encrypted file by file, so little comes back from it.",
            "Scan with root", () -> { if (allowed()) start(true); });
        ScrollView scroll = new ScrollView(this);
        scroll.addView(all);
        setContentView(scroll);
    }

    /** Whether files can be read and written. Asks if not. */
    private boolean allowed() {
        if (Build.VERSION.SDK_INT >= 30) {
            if (Environment.isExternalStorageManager()) return true;
            new AlertDialog.Builder(this)
                .setTitle("Allow access to files")
                .setMessage("Recuva needs this to find deleted files and to save what it recovers. Nothing leaves the phone.")
                .setNegativeButton("Cancel", null)
                .setPositiveButton("Open settings", (d, w) -> {
                    Uri me = Uri.parse("package:" + getPackageName());
                    startActivity(new Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION, me));
                }).show();
            return false;
        }
        if (checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) == 0) return true;
        requestPermissions(new String[] {Manifest.permission.READ_EXTERNAL_STORAGE, Manifest.permission.WRITE_EXTERNAL_STORAGE}, 1);
        return false;
    }

    // The trash

    private static void collect(File dir, List<File> out, int depth) {
        File[] all = depth > 24 ? null : dir.listFiles();
        if (all == null) return;
        for (File f : all) {
            if (f.isDirectory()) collect(f, out, depth + 1);
            else if (TRASHED.matcher(f.getName()).matches()) out.add(f);
        }
    }

    private void trash() {
        Toast.makeText(this, "Looking\u2026", Toast.LENGTH_SHORT).show();
        new Thread(() -> {
            List<File> found = new ArrayList<>();
            collect(new File(STORAGE), found, 0);
            found.sort((a, b) -> Long.compare(b.lastModified(), a.lastModified()));
            runOnUiThread(() -> showTrash(found));
        }).start();
    }

    private void showTrash(List<File> found) {
        if (isFinishing()) return;
        home = false;
        LinearLayout all = new LinearLayout(this);
        all.setOrientation(LinearLayout.VERTICAL);
        List<String> rows = new ArrayList<>();
        for (File f : found) {
            Matcher m = TRASHED.matcher(f.getName());
            m.matches();
            long days = Math.max(0, (Long.parseLong(m.group(1)) - System.currentTimeMillis() / 1000) / 86400);
            String in = f.getParent().replace(STORAGE + "/", "");
            rows.add(m.group(2) + "\n" + Formatter.formatFileSize(this, f.length()) + ", " + in + ", " + days + " days left");
        }
        ListView list = new ListView(this);
        list.setChoiceMode(ListView.CHOICE_MODE_MULTIPLE);
        list.setAdapter(new ArrayAdapter<>(this, android.R.layout.simple_list_item_multiple_choice, rows));
        TextView none = text(found.isEmpty() ? "The trash is empty." : found.size() + (found.size() == 1 ? " file" : " files") + ". Choose what you want back.", 15, true);
        none.setPadding(dp(16), dp(16), dp(16), dp(8));
        all.addView(none);
        all.addView(list, new LinearLayout.LayoutParams(-1, 0, 1));
        LinearLayout foot = new LinearLayout(this);
        foot.setGravity(Gravity.END);
        foot.setPadding(dp(12), dp(8), dp(12), dp(8));
        Button every = new Button(this);
        every.setText("Select all");
        every.setAllCaps(false);
        every.setOnClickListener(v -> { for (int i = 0; i < rows.size(); i++) list.setItemChecked(i, true); });
        Button back = new Button(this);
        back.setText("Restore");
        back.setAllCaps(false);
        back.setOnClickListener(v -> {
            int done = 0, bad = 0;
            for (int i = 0; i < found.size(); i++) if (list.isItemChecked(i)) { if (restore(found.get(i))) done++; else bad++; }
            Toast.makeText(this, done + " restored" + (bad > 0 ? ", " + bad + " could not be" : ""), Toast.LENGTH_LONG).show();
            trash();
        });
        every.setEnabled(!found.isEmpty());
        back.setEnabled(!found.isEmpty());
        if (!found.isEmpty()) strong(back);
        foot.addView(every);
        foot.addView(back);
        all.addView(foot);
        setContentView(all);
    }

    /** Gives a file its name back, beside where it was. It never replaces another file. */
    private static boolean restore(File f) {
        Matcher m = TRASHED.matcher(f.getName());
        if (!m.matches()) return false;
        String name = m.group(2);
        int dot = name.lastIndexOf('.');
        String stem = dot > 0 ? name.substring(0, dot) : name, ext = dot > 0 ? name.substring(dot) : "";
        File to = new File(f.getParentFile(), name);
        for (int n = 2; to.exists(); n++) to = new File(f.getParentFile(), stem + " (" + n + ")" + ext);
        return f.renameTo(to);
    }

    // The engine

    private void start(boolean root) {
        stop();
        home = false;
        TextView wait = text(root ? "Waiting for root\u2026" : "Starting\u2026", 16, false);
        wait.setGravity(Gravity.CENTER);
        setContentView(wait);
        String path = getApplicationInfo().nativeLibraryDir + "/librecuva.so";
        String args = "ui --no-open --port 0 --print-url";
        List<String> command = new ArrayList<>();
        if (root) {
            command.add("su");
            command.add("-c");
            command.add("HOME='" + STORAGE + "' '" + path + "' " + args);
        } else {
            command.add(path);
            for (String a : args.split(" ")) command.add(a);
        }
        new Thread(() -> {
            String url = null;
            Process p = null;
            try {
                ProcessBuilder b = new ProcessBuilder(command);
                b.environment().put("HOME", STORAGE);
                p = b.start();
                url = new BufferedReader(new InputStreamReader(p.getInputStream())).readLine();
            } catch (java.io.IOException e) {
                // There is no su on this phone.
            }
            boolean good = url != null && url.startsWith("http://127.0.0.1:");
            if (!good && p != null) p.destroy();
            Process running = good ? p : null;
            String at = url;
            runOnUiThread(() -> {
                if (good && !isDestroyed()) { engine = running; show(at); return; }
                if (running != null) running.destroy();
                if (isDestroyed()) return;
                home();
                new AlertDialog.Builder(this)
                    .setTitle(root ? "This phone gives no root access" : "Recuva didn\u2019t start")
                    .setMessage(root ? "A memory card or a USB drive can still be scanned on a computer." : "Its engine ended before it was ready.")
                    .setPositiveButton("Close", null).show();
            });
        }).start();
    }

    private void show(String url) {
        // A scan stops with the app, so the screen stays on.
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        web = new WebView(this);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setAllowContentAccess(false);
        String origin = url.substring(0, url.indexOf('/', 8) + 1);
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                return !r.getUrl().toString().startsWith(origin);
            }
        });
        if (getActionBar() != null) getActionBar().hide();
        setContentView(web);
        web.loadUrl(url);
    }

    private void stop() {
        if (web != null) { web.destroy(); web = null; }
        // The engine ends with its input.
        if (engine != null) {
            try { engine.getOutputStream().close(); } catch (java.io.IOException e) { /* It has ended. */ }
            engine.destroy();
            engine = null;
        }
        getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        if (getActionBar() != null) getActionBar().show();
    }

    @Override
    public void onBackPressed() {
        if (web == null) {
            if (home) super.onBackPressed(); else home();
            return;
        }
        // Closes what is open in the page first.
        web.evaluateJavascript("(()=>{const d=[...document.querySelectorAll('dialog[open]')].pop(),r=document.querySelector('.drawer');"
            + "if(d){d.close();return 1}if(r){r.classList.remove('drawer');return 1}return 0})()", said -> {
            if ("1".equals(said) || isDestroyed()) return;
            new AlertDialog.Builder(this).setMessage("Leave this scan? Files that you haven\u2019t recovered need another scan.")
                .setNegativeButton("Stay", null)
                .setPositiveButton("Leave", (d, w) -> { stop(); home(); }).show();
        });
    }

    @Override
    protected void onDestroy() {
        stop();
        super.onDestroy();
    }
}
