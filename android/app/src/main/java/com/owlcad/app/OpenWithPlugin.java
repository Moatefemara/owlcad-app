package com.owlcad.app;

import android.content.ContentResolver;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;

/**
 * Hands files that Android opens with OWLCAD ("Open with", "Share") to the web app.
 * The content:// stream is copied into the app cache and the web side reads it from there.
 */
@CapacitorPlugin(name = "OpenWith")
public class OpenWithPlugin extends Plugin {
    private JSObject pending = null;

    @Override
    public void load() {
        Intent intent = getActivity().getIntent();
        if (intent != null) handle(intent, false);
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        handle(intent, true);
    }

    @PluginMethod
    public synchronized void getPendingFile(PluginCall call) {
        JSObject ret = new JSObject();
        if (pending != null) {
            ret.put("file", pending);
            pending = null;
        }
        call.resolve(ret);
    }

    private void handle(Intent intent, boolean live) { // live: arrived while running
        Uri uri = null;
        String action = intent.getAction();
        if (Intent.ACTION_VIEW.equals(action)) {
            uri = intent.getData();
        } else if (Intent.ACTION_SEND.equals(action)) {
            Object extra = intent.getParcelableExtra(Intent.EXTRA_STREAM);
            if (extra instanceof Uri) uri = (Uri) extra;
        }
        if (uri == null) return;
        final Uri src = uri;
        final String mime = intent.getType();
        new Thread(() -> {
            try {
                JSObject f = copyToCache(src, mime);
                if (f == null) return;
                synchronized (OpenWithPlugin.this) {
                    if (hasListeners("fileOpened")) notifyListeners("fileOpened", f, false);
                    else pending = f;
                }
            } catch (Exception e) {
                android.util.Log.e("OWLCAD", "open-with failed", e);
            }
        }).start();
    }

    private JSObject copyToCache(Uri uri, String mime) throws Exception {
        ContentResolver cr = getContext().getContentResolver();
        String name = displayName(cr, uri);
        if (name == null || name.trim().isEmpty()) name = "drawing";
        name = name.replaceAll("[\\\\/:*?\"<>|]", "_");
        File dir = new File(getContext().getCacheDir(), "incoming");
        if (!dir.exists()) dir.mkdirs();
        File[] old = dir.listFiles();
        if (old != null) for (File o : old) o.delete();
        File out = new File(dir, name);
        long size = 0;
        try (InputStream in = cr.openInputStream(uri); OutputStream os = new FileOutputStream(out)) {
            if (in == null) return null;
            byte[] buf = new byte[1 << 16];
            int n;
            while ((n = in.read(buf)) > 0) {
                os.write(buf, 0, n);
                size += n;
            }
        }
        JSObject f = new JSObject();
        f.put("path", out.getAbsolutePath());
        f.put("name", name);
        f.put("size", size);
        if (mime != null) f.put("mime", mime);
        return f;
    }

    private String displayName(ContentResolver cr, Uri uri) {
        if ("file".equals(uri.getScheme())) return new File(uri.getPath()).getName();
        try (Cursor c = cr.query(uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
            if (c != null && c.moveToFirst()) {
                int i = c.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (i >= 0) return c.getString(i);
            }
        } catch (Exception ignored) {
        }
        String last = uri.getLastPathSegment();
        return last != null ? last.substring(last.lastIndexOf('/') + 1) : null;
    }
}
