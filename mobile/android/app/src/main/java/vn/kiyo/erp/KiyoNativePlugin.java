package vn.kiyo.erp;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.net.Uri;
import android.os.Build;
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.provider.MediaStore;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.InputStream;
import java.io.OutputStream;

/** Lưu tệp vào thư mục Tải về và in tài liệu, hai việc WebView không tự làm được. */
@CapacitorPlugin(name = "KiyoNative")
public class KiyoNativePlugin extends Plugin {

    // Giữ tham chiếu tới khi in xong, nếu không WebView có thể bị thu hồi giữa chừng.
    private WebView printView;

    @PluginMethod
    public void saveToDownloads(PluginCall call) {
        String uri = call.getString("uri");
        String name = call.getString("name");
        if (uri == null || name == null) {
            call.reject("Thiếu tệp cần lưu.");
            return;
        }
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            call.reject("Thiết bị không có kho Tải về dùng chung.");
            return;
        }
        getBridge().execute(() -> {
            ContentResolver resolver = getContext().getContentResolver();
            ContentValues values = new ContentValues();
            values.put(MediaStore.Downloads.DISPLAY_NAME, name);
            values.put(MediaStore.Downloads.MIME_TYPE, call.getString("mimeType", "application/octet-stream"));
            values.put(MediaStore.Downloads.IS_PENDING, 1);
            Uri target = null;
            try {
                target = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                if (target == null) throw new java.io.IOException("Không tạo được tệp.");
                try (InputStream in = resolver.openInputStream(Uri.parse(uri)); OutputStream out = resolver.openOutputStream(target)) {
                    byte[] buffer = new byte[65536];
                    for (int count = in.read(buffer); count >= 0; count = in.read(buffer)) out.write(buffer, 0, count);
                }
                values.clear();
                values.put(MediaStore.Downloads.IS_PENDING, 0);
                resolver.update(target, values, null, null);
                call.resolve();
            } catch (Exception error) {
                if (target != null) resolver.delete(target, null, null);
                call.reject(error.getMessage(), error);
            }
        });
    }

    @PluginMethod
    public void print(PluginCall call) {
        String html = call.getString("html");
        String title = call.getString("title", "KIYO ERP");
        getActivity().runOnUiThread(() -> {
            if (html == null) {
                startPrint(getBridge().getWebView(), title, call);
                return;
            }
            printView = new WebView(getActivity());
            printView.setWebViewClient(new WebViewClient() {
                @Override
                public void onPageFinished(WebView view, String url) {
                    view.setWebViewClient(new WebViewClient());
                    startPrint(view, title, call);
                }
            });
            printView.loadDataWithBaseURL(null, html, "text/html", "UTF-8", null);
        });
    }

    private void startPrint(WebView view, String title, PluginCall call) {
        try {
            PrintManager manager = (PrintManager) getActivity().getSystemService(Context.PRINT_SERVICE);
            manager.print(title, view.createPrintDocumentAdapter(title), new PrintAttributes.Builder().build());
            call.resolve();
        } catch (Exception error) {
            call.reject(error.getMessage(), error);
        }
    }
}
