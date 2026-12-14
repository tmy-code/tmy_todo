package com.tmycode.tmy_todo;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // In-app updater (ADR 0005): a plugin of our own, so it is registered by hand, before the bridge starts.
        registerPlugin(com.tmycode.updater.AppUpdaterPlugin.class);
        // Google Calendar access (ADR 0006).
        registerPlugin(com.tmycode.calendarauth.CalendarAuthPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
