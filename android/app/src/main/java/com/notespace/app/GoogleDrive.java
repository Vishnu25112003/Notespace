package com.notespace.app;

import android.app.Activity;
import androidx.activity.result.ActivityResult;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.IntentSenderRequest;
import androidx.activity.result.contract.ActivityResultContracts;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.auth.api.identity.AuthorizationRequest;
import com.google.android.gms.auth.api.identity.AuthorizationResult;
import com.google.android.gms.auth.api.identity.ClearTokenRequest;
import com.google.android.gms.auth.api.identity.Identity;
import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.common.api.CommonStatusCodes;
import com.google.android.gms.common.api.Scope;
import java.util.List;

/** Asks Google for access to this app's own hidden folder in the user's Drive. Google keeps and renews the access itself. */
@CapacitorPlugin(name = "GoogleDrive")
public class GoogleDrive extends Plugin {

    private static final String SCOPE = "https://www.googleapis.com/auth/drive.appdata";

    private ActivityResultLauncher<IntentSenderRequest> consent;
    private PluginCall waiting;

    @Override
    public void load() {
        consent = bridge.registerForActivityResult(new ActivityResultContracts.StartIntentSenderForResult(), this::onConsent);
    }

    /** `ask`: may show Google's account and permission screens. Without it, fails with SIGN_IN when they are needed. */
    @PluginMethod
    public void getToken(PluginCall call) {
        boolean ask = Boolean.TRUE.equals(call.getBoolean("ask", false));
        AuthorizationRequest request = AuthorizationRequest.builder()
            .setRequestedScopes(List.of(new Scope(SCOPE)))
            // Google remembers the last account, also after a sign-out: without this nobody could choose another one
            .setPrompt(ask ? AuthorizationRequest.Prompt.SELECT_ACCOUNT : AuthorizationRequest.Prompt.NOT_SET)
            .build();
        Identity.getAuthorizationClient(getActivity())
            .authorize(request)
            .addOnSuccessListener(result -> {
                if (!result.hasResolution()) finish(call, result);
                else if (!ask) call.reject("Sign in with Google", "SIGN_IN");
                else if (waiting != null) call.reject("Google's screen is already open", "CANCELLED");
                else {
                    waiting = call;
                    consent.launch(new IntentSenderRequest.Builder(result.getPendingIntent().getIntentSender()).build());
                }
            })
            .addOnFailureListener(e -> fail(call, e));
    }

    /** Google said this token no longer works: the next getToken must bring a new one. */
    @PluginMethod
    public void forgetToken(PluginCall call) {
        Identity.getAuthorizationClient(getActivity())
            .clearToken(ClearTokenRequest.builder().setToken(call.getString("token", "")).build())
            .addOnSuccessListener(done -> call.resolve())
            .addOnFailureListener(e -> fail(call, e));
    }

    private void onConsent(ActivityResult answer) {
        PluginCall call = waiting;
        waiting = null;
        if (call == null) return; // Android restarted the app meanwhile; the user taps the button again
        // A failure such as a wrong app setup also arrives as "cancelled", with the reason inside
        if (answer.getResultCode() != Activity.RESULT_OK && answer.getData() == null) {
            call.reject("Sign-in was cancelled", "CANCELLED");
            return;
        }
        try {
            finish(call, Identity.getAuthorizationClient(getActivity()).getAuthorizationResultFromIntent(answer.getData()));
        } catch (ApiException e) {
            fail(call, e);
        }
    }

    private void finish(PluginCall call, AuthorizationResult result) {
        if (result.getAccessToken() == null || !result.getGrantedScopes().contains(SCOPE)) {
            call.reject("Drive access was not allowed", "NOT_ALLOWED");
            return;
        }
        JSObject answer = new JSObject();
        answer.put("token", result.getAccessToken());
        call.resolve(answer);
    }

    private void fail(PluginCall call, Exception e) {
        int status = e instanceof ApiException ? ((ApiException) e).getStatusCode() : CommonStatusCodes.ERROR;
        String code = switch (status) {
            case CommonStatusCodes.CANCELED -> "CANCELLED";
            case CommonStatusCodes.NETWORK_ERROR, CommonStatusCodes.TIMEOUT -> "OFFLINE";
            default -> "GOOGLE";
        };
        call.reject(e.getMessage() + " (" + status + ")", code, e);
    }
}
