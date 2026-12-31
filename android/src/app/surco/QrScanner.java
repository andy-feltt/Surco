package app.surco;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.graphics.ImageFormat;
import android.graphics.SurfaceTexture;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.hardware.Camera;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.TextureView;
import android.view.View;
import android.view.WindowManager;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import com.google.zxing.BinaryBitmap;
import com.google.zxing.DecodeHintType;
import com.google.zxing.LuminanceSource;
import com.google.zxing.PlanarYUVLuminanceSource;
import com.google.zxing.RGBLuminanceSource;
import com.google.zxing.common.HybridBinarizer;
import com.google.zxing.qrcode.QRCodeReader;
import java.io.IOException;
import java.io.InputStream;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Non-exported, local-only scanner. Decode a preview frame or an explicitly selected image.
 * Camera's compatibility API also supports the older Android 8 devices served by this APK. */
@SuppressWarnings("deprecation")
public final class QrScanner extends Activity implements TextureView.SurfaceTextureListener {
    static final int SCAN = 43;
    private static final int PERMISSION = 44, FILE = 45;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService decoder = Executors.newSingleThreadExecutor();
    private Camera camera;
    private TextureView preview;
    private FrameLayout frame;
    private TextView hint;
    private boolean visible, awaitingImage, allowCamera;
    private int width, height;

    private int dp(int value) { return Math.round(value * getResources().getDisplayMetrics().density); }

    private TextView text(String label, int size, String face) {
        TextView view = new TextView(this);
        view.setText(label);
        view.setTextColor(0xfff2f1ed);
        view.setTextSize(size);
        view.setTypeface(Typeface.createFromAsset(getAssets(), "fonts/" + face + ".ttf"));
        view.setGravity(Gravity.CENTER);
        view.setPadding(dp(8), dp(8), dp(8), dp(8));
        return view;
    }

    @Override public void onCreate(Bundle saved) {
        super.onCreate(saved);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setFitsSystemWindows(true);
        root.setGravity(Gravity.CENTER_HORIZONTAL);
        root.setBackgroundColor(Color.BLACK);
        root.addView(text("Vincular por QR", 36, "jersey"));
        frame = new FrameLayout(this);
        frame.setClipChildren(true);
        root.addView(frame, new LinearLayout.LayoutParams(-1, 0, 1));
        preview = new TextureView(this);
        preview.setSurfaceTextureListener(this);
        frame.addView(preview, new FrameLayout.LayoutParams(-1, -1, Gravity.CENTER));
        hint = text("Apunta la cámara al QR de los ajustes de Surco en Windows.", 13, "mono");
        root.addView(hint, -1, -2);
        LinearLayout row = new LinearLayout(this);
        row.setGravity(Gravity.CENTER);
        row.setPadding(dp(12), dp(8), dp(12), dp(16));
        TextView photo = text("Abrir imagen", 14, "mono-bold");
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(0xfff2f1ed);
        bg.setCornerRadius(dp(12));
        photo.setBackground(bg);
        photo.setTextColor(0xff151619);
        photo.setOnClickListener(v -> pickImage());
        row.addView(photo, new LinearLayout.LayoutParams(0, dp(50), 1));
        TextView close = text("Cancelar", 14, "mono-bold");
        close.setOnClickListener(v -> finish());
        row.addView(close, new LinearLayout.LayoutParams(0, dp(50), 1));
        root.addView(row, -1, -2);
        setContentView(root);
        awaitingImage = saved != null && saved.getBoolean("image");
        allowCamera = checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED;
        if (!allowCamera && saved == null) requestPermissions(new String[]{Manifest.permission.CAMERA}, PERMISSION);
        else if (!allowCamera) cameraUnavailable();
    }

    @Override protected void onSaveInstanceState(Bundle saved) {
        super.onSaveInstanceState(saved);
        saved.putBoolean("image", awaitingImage);
    }

    @Override public void onRequestPermissionsResult(int code, String[] names, int[] results) {
        super.onRequestPermissionsResult(code, names, results);
        if (code != PERMISSION) return;
        allowCamera = results.length != 0 && results[0] == PackageManager.PERMISSION_GRANTED;
        if (allowCamera) startCamera();
        else cameraUnavailable();
    }

    private void cameraUnavailable() {
        stopCamera();
        hint.setText("Sin acceso a la cámara. Puedes elegir una imagen del QR guardada en tu teléfono.");
    }

    private void startCamera() {
        if (!allowCamera || awaitingImage || camera != null || !visible || !preview.isAvailable()) return;
        try {
            Camera.CameraInfo info = new Camera.CameraInfo();
            int index = 0;
            for (int i = 0; i < Camera.getNumberOfCameras(); i++) {
                Camera.getCameraInfo(i, info);
                if (info.facing == Camera.CameraInfo.CAMERA_FACING_BACK) { index = i; break; }
            }
            Camera.getCameraInfo(index, info);
            camera = Camera.open(index);
            Camera.Parameters params = camera.getParameters();
            Camera.Size best = params.getPreviewSize();
            for (Camera.Size size : params.getSupportedPreviewSizes()) {
                if (Math.abs(size.width * size.height - 921600) < Math.abs(best.width * best.height - 921600))
                    best = size;
            }
            width = best.width;
            height = best.height;
            params.setPreviewSize(width, height);
            params.setPreviewFormat(ImageFormat.NV21);
            List<String> modes = params.getSupportedFocusModes();
            if (modes != null && modes.contains(Camera.Parameters.FOCUS_MODE_CONTINUOUS_PICTURE))
                params.setFocusMode(Camera.Parameters.FOCUS_MODE_CONTINUOUS_PICTURE);
            camera.setParameters(params);
            int rotation = 90 * getWindowManager().getDefaultDisplay().getRotation();
            int angle = info.facing == Camera.CameraInfo.CAMERA_FACING_FRONT
                    ? (720 - info.orientation - rotation) % 360 : (info.orientation - rotation + 360) % 360;
            camera.setDisplayOrientation(angle);
            int w = angle % 180 == 0 ? width : height, h = angle % 180 == 0 ? height : width;
            float scale = Math.max(frame.getWidth()/(float) w, frame.getHeight()/(float) h);
            preview.setLayoutParams(new FrameLayout.LayoutParams(Math.round(w*scale), Math.round(h*scale), Gravity.CENTER));
            camera.setErrorCallback((error, which) -> { if (which == camera) cameraUnavailable(); });
            camera.setPreviewTexture(preview.getSurfaceTexture());
            camera.startPreview();
            requestFrame();
        } catch (RuntimeException | IOException unavailable) { cameraUnavailable(); }
    }

    private void requestFrame() {
        if (camera == null || !visible || awaitingImage) return;
        try {
            camera.setOneShotPreviewCallback((bytes, which) -> {
                if (which != camera || !visible || decoder.isShutdown()) return;
                int w = width, h = height;
                decoder.execute(() -> {
                    String value = bytes == null || bytes.length < w*h ? null :
                            decode(new PlanarYUVLuminanceSource(bytes, w, h, 0, 0, w, h, false));
                    main.post(() -> {
                        if (which != camera || !visible || awaitingImage) return;
                        if (!accept(value)) main.postDelayed(this::requestFrame, 180);
                    });
                });
            });
        } catch (RuntimeException unavailable) { cameraUnavailable(); }
    }

    private static String decode(LuminanceSource source) {
        try {
            return new QRCodeReader().decode(new BinaryBitmap(new HybridBinarizer(source)),
                    Collections.singletonMap(DecodeHintType.TRY_HARDER, Boolean.TRUE)).getText();
        } catch (Exception unreadable) { return null; }
    }

    private boolean accept(String value) {
        if (value == null || isFinishing() || isDestroyed()) return false;
        if (LanLink.parseQr(value) == null) {
            hint.setText("Ese QR no es de Surco. Busca el QR de tu PC en Ajustes.");
            return false;
        }
        setResult(RESULT_OK, new Intent().putExtra("pair", value));
        finish();
        return true;
    }

    private void pickImage() {
        if (awaitingImage) return;
        Intent open = new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("image/*").addCategory(Intent.CATEGORY_OPENABLE);
        try {
            awaitingImage = true;
            stopCamera();
            startActivityForResult(open, FILE);
        } catch (RuntimeException unavailable) {
            awaitingImage = false;
            hint.setText("No se pudo abrir el selector de imágenes.");
            startCamera();
        }
    }

    @Override protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        if (code != FILE) return;
        Uri file = data == null ? null : data.getData();
        if (result != RESULT_OK || file == null || !"content".equals(file.getScheme())) {
            awaitingImage = false;
            startCamera();
            return;
        }
        hint.setText("Leyendo imagen…");
        decoder.execute(() -> {
            String value = readImage(file);
            main.post(() -> {
                if (isDestroyed() || isFinishing()) return;
                awaitingImage = false;
                if (!accept(value)) {
                    if (value == null) hint.setText("No se detectó un QR. Prueba una imagen más nítida.");
                    startCamera();
                }
            });
        });
    }

    private String readImage(Uri file) {
        Bitmap image = null;
        try {
            BitmapFactory.Options options = new BitmapFactory.Options();
            options.inJustDecodeBounds = true;
            try (InputStream stream = getContentResolver().openInputStream(file)) {
                BitmapFactory.decodeStream(stream, null, options);
            }
            if (options.outWidth <= 0 || options.outHeight <= 0 || Math.max(options.outWidth, options.outHeight) > 32768)
                return null;
            options.inJustDecodeBounds = false;
            options.inSampleSize = 1;
            while (Math.max(options.outWidth, options.outHeight) / options.inSampleSize > 2048)
                options.inSampleSize *= 2;
            try (InputStream stream = getContentResolver().openInputStream(file)) {
                image = BitmapFactory.decodeStream(stream, null, options);
            }
            if (image == null) return null;
            int w = image.getWidth(), h = image.getHeight();
            int[] pixels = new int[w*h];
            image.getPixels(pixels, 0, w, 0, 0, w, h);
            return decode(new RGBLuminanceSource(w, h, pixels));
        } catch (Exception | OutOfMemoryError invalidImage) { return null; }
        finally { if (image != null) image.recycle(); }
    }

    private void stopCamera() {
        if (camera == null) return;
        Camera old = camera;
        camera = null;
        try { old.stopPreview(); } catch (RuntimeException ignored) {}
        old.release();
    }

    @Override protected void onResume() { super.onResume(); visible = true; startCamera(); }
    @Override protected void onPause() { visible = false; stopCamera(); super.onPause(); }
    @Override protected void onDestroy() {
        main.removeCallbacksAndMessages(null);
        decoder.shutdownNow();
        super.onDestroy();
    }
    @Override public void onSurfaceTextureAvailable(SurfaceTexture s, int w, int h) { startCamera(); }
    @Override public void onSurfaceTextureSizeChanged(SurfaceTexture s, int w, int h) {}
    @Override public void onSurfaceTextureUpdated(SurfaceTexture s) {}
    @Override public boolean onSurfaceTextureDestroyed(SurfaceTexture s) { stopCamera(); return true; }
}
