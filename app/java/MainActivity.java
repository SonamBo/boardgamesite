package com.pixelartgames.boardgamesite;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(ScreenEdgesPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
