package com.pixelartgames.boardgamesite;

import android.graphics.Color;
import android.view.View;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Colours the strips behind the status and navigation bars to match the page (called from app-shell.js). */
@CapacitorPlugin(name = "ScreenEdges")
public class ScreenEdgesPlugin extends Plugin {
    @PluginMethod
    public void setColor(PluginCall call) {
        final int color;
        try {
            color = Color.parseColor(call.getString("color", "#FFF7EC"));
        } catch (IllegalArgumentException e) {
            call.reject("Not a colour");
            return;
        }
        getActivity().runOnUiThread(() -> {
            getActivity().getWindow().getDecorView().setBackgroundColor(color);
            View parent = (View) getBridge().getWebView().getParent();
            if (parent != null) parent.setBackgroundColor(color);
            call.resolve();
        });
    }
}
