package app.tasktracker.widget;

import android.content.Context;
import android.net.Uri;
import android.util.Log;

import com.google.android.gms.tasks.Tasks;
import com.google.firebase.auth.FirebaseAuth;
import com.google.firebase.auth.FirebaseUser;
import com.google.firebase.auth.GetTokenResult;

import org.json.JSONObject;

import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.TimeUnit;

/**
 * Saves a widget tick to Firestore over its REST API, signed in as the same
 * user as the app (the phone's Firebase sign-in). Only "completed" and
 * "completedAt" are changed, which the database rules allow.
 */
final class FirestoreRest {

    private static final String TAG = "TaskWidget";

    private FirestoreRest() {}

    /** Returns true when the database accepted the change. Runs off the main thread. */
    static boolean markCompleted(Context context, String taskId, String completedAt) {
        try {
            String uid = WidgetStore.uid(context);
            String project = WidgetStore.projectId(context);
            String database = WidgetStore.databaseId(context);
            if (uid == null || project == null || project.isEmpty()) return false;
            if (database == null || database.isEmpty()) database = "(default)";

            FirebaseUser user = FirebaseAuth.getInstance().getCurrentUser();
            if (user == null || !uid.equals(user.getUid())) {
                // Signed in another way (email or guest): the app saves it when opened
                return false;
            }
            GetTokenResult token = Tasks.await(user.getIdToken(false), 15, TimeUnit.SECONDS);
            if (token == null || token.getToken() == null) return false;

            String url = "https://firestore.googleapis.com/v1/projects/" + Uri.encode(project)
                    + "/databases/" + Uri.encode(database)
                    + "/documents/tasks/" + Uri.encode(taskId)
                    + "?updateMask.fieldPaths=completed&updateMask.fieldPaths=completedAt"
                    + "&currentDocument.exists=true";

            JSONObject fields = new JSONObject();
            fields.put("completed", new JSONObject().put("booleanValue", true));
            fields.put("completedAt", new JSONObject().put("stringValue", completedAt));
            byte[] body = new JSONObject().put("fields", fields).toString()
                    .getBytes(StandardCharsets.UTF_8);

            HttpURLConnection conn = (HttpURLConnection) new URL(url).openConnection();
            try {
                // HttpURLConnection has no PATCH; Google APIs accept this override
                conn.setRequestMethod("POST");
                conn.setRequestProperty("X-HTTP-Method-Override", "PATCH");
                conn.setRequestProperty("Authorization", "Bearer " + token.getToken());
                conn.setRequestProperty("Content-Type", "application/json; charset=utf-8");
                conn.setConnectTimeout(10000);
                conn.setReadTimeout(10000);
                conn.setDoOutput(true);
                try (OutputStream out = conn.getOutputStream()) {
                    out.write(body);
                }
                int code = conn.getResponseCode();
                if (code < 200 || code >= 300) {
                    Log.w(TAG, "Firestore update failed: HTTP " + code);
                    return false;
                }
                return true;
            } finally {
                conn.disconnect();
            }
        } catch (Exception e) {
            Log.w(TAG, "Firestore update failed", e);
            return false;
        }
    }
}
