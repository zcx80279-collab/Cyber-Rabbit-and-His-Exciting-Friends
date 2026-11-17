package com.chacha.magicrabbit.mobile;

import com.getcapacitor.BridgeActivity;
import android.os.Bundle;
import androidx.webkit.WebViewFeature;

public class MainActivity extends BridgeActivity {
    @Override public void onCreate(Bundle savedInstanceState) {
        registerPlugin(RabbitNativePlugin.class);
        super.onCreate(savedInstanceState);
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            getBridge().getWebView().removeJavascriptInterface("androidBridge");
            getBridge().getWebView().loadUrl("about:blank");
            new android.app.AlertDialog.Builder(this).setMessage("Android System WebView를 업데이트한 뒤 다시 실행해 주세요.")
                .setPositiveButton("확인", (dialog, which) -> finish()).show();
        }
    }
}
