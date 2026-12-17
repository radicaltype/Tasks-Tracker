package app.tasktracker;

import android.accounts.Account;
import android.app.Activity;
import android.app.PendingIntent;

import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.IntentSenderRequest;
import androidx.activity.result.contract.ActivityResultContracts;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.auth.GoogleAuthUtil;
import com.google.android.gms.auth.api.identity.AuthorizationRequest;
import com.google.android.gms.auth.api.identity.AuthorizationResult;
import com.google.android.gms.auth.api.identity.Identity;
import com.google.android.gms.auth.api.signin.GoogleSignInAccount;
import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.common.api.Scope;

import java.util.Collections;

/**
 * Gets a Google access token for the Google Tasks API.
 *
 * Uses Google's AuthorizationClient, which works with the Android OAuth client
 * already registered for this package and signing key (the same one Firebase
 * Google sign-in uses), so no extra client ID is needed in the app.
 *
 * - authorize({ interactive, email }) returns { accessToken, email }.
 *   The first call shows Google's consent screen; later calls are silent.
 *   With interactive=false it never shows UI and rejects with NEEDS_CONSENT.
 * - clearCachedToken({ token }) drops a token from the device cache so the
 *   next authorize() returns a fresh one (used after a 401 from the API).
 */
@CapacitorPlugin(name = "GoogleTasksAuth")
public class GoogleTasksAuthPlugin extends Plugin {

    static final String TASKS_SCOPE = "https://www.googleapis.com/auth/tasks";

    private ActivityResultLauncher<IntentSenderRequest> consentLauncher;
    private PluginCall pendingCall;

    @Override
    public void load() {
        consentLauncher = getActivity().registerForActivityResult(
            new ActivityResultContracts.StartIntentSenderForResult(),
            result -> {
                PluginCall call = pendingCall;
                pendingCall = null;
                if (call == null) {
                    return;
                }
                if (result.getResultCode() != Activity.RESULT_OK) {
                    call.reject("Google Tasks access was not granted.", "CANCELED");
                    return;
                }
                try {
                    AuthorizationResult authResult = Identity
                        .getAuthorizationClient(getContext())
                        .getAuthorizationResultFromIntent(result.getData());
                    resolveWith(call, authResult);
                } catch (ApiException e) {
                    call.reject(e.getMessage(), "AUTH_FAILED_" + e.getStatusCode());
                } catch (Exception e) {
                    call.reject(e.getMessage(), "AUTH_FAILED");
                }
            }
        );
    }

    @PluginMethod
    public void authorize(final PluginCall call) {
        final boolean interactive = Boolean.TRUE.equals(call.getBoolean("interactive", true));
        String email = call.getString("email");

        AuthorizationRequest.Builder builder = AuthorizationRequest.builder()
            .setRequestedScopes(Collections.singletonList(new Scope(TASKS_SCOPE)));
        if (email != null && !email.isEmpty()) {
            builder.setAccount(new Account(email, "com.google"));
        }

        Identity.getAuthorizationClient(getContext())
            .authorize(builder.build())
            .addOnSuccessListener(authResult -> {
                if (authResult.hasResolution()) {
                    if (!interactive) {
                        call.reject("Google Tasks needs you to approve access again.", "NEEDS_CONSENT");
                        return;
                    }
                    PendingIntent pendingIntent = authResult.getPendingIntent();
                    if (pendingIntent == null) {
                        call.reject("Google did not return a consent screen.", "AUTH_FAILED");
                        return;
                    }
                    if (pendingCall != null) {
                        pendingCall.reject("Replaced by a newer request.", "CANCELED");
                    }
                    pendingCall = call;
                    getActivity().runOnUiThread(() -> {
                        try {
                            consentLauncher.launch(new IntentSenderRequest.Builder(pendingIntent.getIntentSender()).build());
                        } catch (Exception e) {
                            pendingCall = null;
                            call.reject(e.getMessage(), "AUTH_FAILED");
                        }
                    });
                } else {
                    resolveWith(call, authResult);
                }
            })
            .addOnFailureListener(e -> {
                String code = "AUTH_FAILED";
                if (e instanceof ApiException) {
                    code = "AUTH_FAILED_" + ((ApiException) e).getStatusCode();
                }
                call.reject(e.getMessage(), code);
            });
    }

    @PluginMethod
    public void clearCachedToken(final PluginCall call) {
        final String token = call.getString("token");
        if (token == null || token.isEmpty()) {
            call.resolve();
            return;
        }
        new Thread(() -> {
            try {
                GoogleAuthUtil.clearToken(getContext(), token);
            } catch (Exception ignored) {
                // Nothing useful to do; the next authorize() will still try.
            }
            call.resolve();
        }).start();
    }

    private void resolveWith(PluginCall call, AuthorizationResult authResult) {
        String accessToken = authResult.getAccessToken();
        if (accessToken == null || accessToken.isEmpty()) {
            call.reject("Google returned no access token.", "NO_TOKEN");
            return;
        }
        JSObject ret = new JSObject();
        ret.put("accessToken", accessToken);
        try {
            GoogleSignInAccount account = authResult.toGoogleSignInAccount();
            if (account != null && account.getEmail() != null) {
                ret.put("email", account.getEmail());
            }
        } catch (Exception ignored) {
            // Email is optional.
        }
        call.resolve(ret);
    }
}
