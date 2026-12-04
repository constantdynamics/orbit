package io.github.constantdynamics.orbit.widget;

import android.content.Context;
import android.content.Intent;
import android.widget.RemoteViews;
import android.widget.RemoteViewsService;
import io.github.constantdynamics.orbit.core.Theme;
import io.github.constantdynamics.orbit.data.OrbitStore;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONObject;

/** List adapter for the Vandaag widget on Android 8–11 (Android 12+ uses RemoteCollectionItems). */
public class TodayWidgetService extends RemoteViewsService {

    @Override
    public RemoteViewsFactory onGetViewFactory(Intent intent) {
        return new Factory(getApplicationContext());
    }

    private static final class Factory implements RemoteViewsFactory {

        private final Context c;
        private List<JSONObject> items = new ArrayList<>();
        private long[] ids = new long[0];
        private Theme theme = Theme.of(null);
        private long now = System.currentTimeMillis();

        Factory(Context c) {
            this.c = c;
        }

        @Override
        public void onCreate() {}

        @Override
        public void onDataSetChanged() {
            JSONObject snap = OrbitStore.snapshot(c);
            now = System.currentTimeMillis();
            theme = Theme.of(snap);
            items = TodayRows.items(snap, now);
            ids = TodayRows.stableIds(items);
        }

        @Override
        public void onDestroy() {
            items.clear();
        }

        @Override
        public int getCount() {
            return items.size();
        }

        @Override
        public RemoteViews getViewAt(int position) {
            if (position < 0 || position >= items.size()) return null;
            return TodayRows.row(c, items.get(position), theme, now);
        }

        @Override
        public RemoteViews getLoadingView() {
            return null;
        }

        @Override
        public int getViewTypeCount() {
            return 1;
        }

        @Override
        public long getItemId(int position) {
            return position < ids.length ? ids[position] : position;
        }

        @Override
        public boolean hasStableIds() {
            return true;
        }
    }
}
