package com.notespace.app;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.ClipData;
import android.content.ClipDescription;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.PersistableBundle;
import android.os.SystemClock;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import android.view.WindowManager;
import androidx.annotation.NonNull;
import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricManager.Authenticators;
import androidx.biometric.BiometricPrompt;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.Collections;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/** What the Vault needs from the phone: a secret only the fingerprint opens, and a private screen and clipboard. */
@CapacitorPlugin(name = "VaultDevice")
public class VaultDevice extends Plugin {

    private static final String ALIAS = "vault-"; // and the vault's ID and the time, so a cancelled setup leaves the earlier key working
    private static final String CHANGED = "The fingerprints on this phone have changed. Use your master password once to turn fingerprint unlock on again.";

    private final Handler main = new Handler(Looper.getMainLooper());
    private final Runnable clearCopied = () -> {
        if (copied != null) clear(getContext());
    };
    private static String copied;
    private boolean expired;

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences("vault", Context.MODE_PRIVATE);
    }

    // ── The secret behind the fingerprint ──

    /** Keeps `data` encrypted by a key inside the phone's secure hardware, which works for one fingerprint touch at a time. */
    @PluginMethod
    public void seal(PluginCall call) {
        String id = call.getString("id"), data = call.getString("data");
        if (id == null || data == null) {
            call.reject("Nothing to keep");
            return;
        }
        String alias = ALIAS + id + "-" + System.currentTimeMillis();
        withFingerprint(call, "Turn on fingerprint unlock", () -> {
            KeyGenerator maker = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
            KeyGenParameterSpec.Builder spec = new KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .setUserAuthenticationRequired(true)
                .setInvalidatedByBiometricEnrollment(true);
            // Older versions ask for a fingerprint at every use unless told otherwise
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) spec.setUserAuthenticationParameters(0, KeyProperties.AUTH_BIOMETRIC_STRONG);
            maker.init(spec.build());
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, maker.generateKey());
            return cipher;
        }, cipher -> {
            byte[] sealed = cipher.doFinal(data.getBytes(StandardCharsets.UTF_8));
            prefs().edit()
                .putString("id", id)
                .putString("alias", alias)
                .putString("iv", Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP))
                .putString("data", Base64.encodeToString(sealed, Base64.NO_WRAP))
                .apply();
            deleteKeys(alias);
            return new JSObject();
        });
    }

    @PluginMethod
    public void open(PluginCall call) {
        SharedPreferences kept = prefs();
        if (!kept.getString("id", "").equals(call.getString("id"))) {
            call.reject("Fingerprint unlock is not set up on this phone. Use your master password.", "GONE");
            return;
        }
        withFingerprint(call, "Open your Vault", () -> {
            KeyStore store = KeyStore.getInstance("AndroidKeyStore");
            store.load(null);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            byte[] iv = Base64.decode(kept.getString("iv", ""), Base64.NO_WRAP);
            cipher.init(Cipher.DECRYPT_MODE, (SecretKey) store.getKey(kept.getString("alias", ""), null), new GCMParameterSpec(128, iv));
            return cipher;
        }, cipher -> {
            byte[] data = cipher.doFinal(Base64.decode(kept.getString("data", ""), Base64.NO_WRAP));
            return new JSObject().put("data", new String(data, StandardCharsets.UTF_8));
        });
    }

    /** Signing out, or fingerprint unlock turned off: nothing of it stays. */
    @PluginMethod
    public void forget(PluginCall call) {
        prefs().edit().clear().apply();
        try {
            deleteKeys(null);
            call.resolve();
        } catch (Exception e) {
            call.reject("The fingerprint key could not be deleted", e);
        }
    }

    private void deleteKeys(String except) throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        for (String old : Collections.list(store.aliases())) if (old.startsWith(ALIAS) && !old.equals(except)) store.deleteEntry(old);
    }

    private interface Prepare {
        Cipher run() throws Exception;
    }

    private interface Use {
        JSObject run(Cipher cipher) throws Exception;
    }

    // Fingerprint only: the phone's PIN never opens the Vault. The master password is the way around.
    private void withFingerprint(PluginCall call, String title, Prepare prepare, Use use) {
        getActivity().runOnUiThread(() -> {
            // The app's own lock goes first, and in the background Android ignores the question without an answer
            if (AppLock.locked || AppLock.prompting || getActivity().getSupportFragmentManager().isStateSaved()) {
                call.reject("Cancelled");
                return;
            }
            int state = BiometricManager.from(getContext()).canAuthenticate(Authenticators.BIOMETRIC_STRONG);
            if (state == BiometricManager.BIOMETRIC_ERROR_NONE_ENROLLED) {
                call.reject("This phone has no fingerprint yet. Add one in the phone's settings, or use your master password.");
                return;
            }
            if (state != BiometricManager.BIOMETRIC_SUCCESS) {
                call.reject("The fingerprint sensor can't be used now. Use your master password.");
                return;
            }
            Cipher cipher;
            try {
                cipher = prepare.run();
            } catch (Exception e) {
                call.reject(CHANGED, "GONE");
                return;
            }
            AppLock.prompting = true;
            BiometricPrompt.AuthenticationCallback answer = new BiometricPrompt.AuthenticationCallback() {
                @Override
                public void onAuthenticationSucceeded(@NonNull BiometricPrompt.AuthenticationResult result) {
                    AppLock.prompting = false;
                    try {
                        call.resolve(use.run(result.getCryptoObject().getCipher()));
                    } catch (Exception e) {
                        call.reject(CHANGED, "GONE");
                    }
                }

                @Override
                public void onAuthenticationError(int code, @NonNull CharSequence message) {
                    AppLock.prompting = false;
                    boolean cancelled =
                        code == BiometricPrompt.ERROR_USER_CANCELED ||
                        code == BiometricPrompt.ERROR_CANCELED ||
                        code == BiometricPrompt.ERROR_NEGATIVE_BUTTON;
                    boolean tooMany = code == BiometricPrompt.ERROR_LOCKOUT || code == BiometricPrompt.ERROR_LOCKOUT_PERMANENT;
                    call.reject(cancelled ? "Cancelled" : tooMany ? "Too many wrong tries. Wait a moment, or use your master password." : message.toString());
                }
            };
            new BiometricPrompt(getActivity(), ContextCompat.getMainExecutor(getContext()), answer).authenticate(
                new BiometricPrompt.PromptInfo.Builder()
                    .setTitle(title)
                    .setNegativeButtonText("Cancel")
                    .setConfirmationRequired(false)
                    .setAllowedAuthenticators(Authenticators.BIOMETRIC_STRONG)
                    .build(),
                new BiometricPrompt.CryptoObject(cipher)
            );
        });
    }

    // ── Screen and clipboard ──

    /** No screenshots, screen recording or picture in the app switcher while the Vault is on the screen. */
    @PluginMethod
    public void hideScreen(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on"));
        getActivity().runOnUiThread(() -> {
            if (on) getActivity().getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
            else getActivity().getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
            call.resolve();
        });
    }

    /** Copies without a preview, and clears it after `seconds`, also while another app is in front. */
    @PluginMethod
    public void copy(PluginCall call) {
        String text = call.getString("text", "");
        long wait = call.getInt("seconds", 30) * 1000L;
        main.post(() -> {
            ClipData clip = ClipData.newPlainText("Notespace", text);
            PersistableBundle extras = new PersistableBundle();
            extras.putBoolean(Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU ? ClipDescription.EXTRA_IS_SENSITIVE : "android.content.extra.IS_SENSITIVE", true);
            clip.getDescription().setExtras(extras);
            getContext().getSystemService(ClipboardManager.class).setPrimaryClip(clip);
            copied = text;
            main.removeCallbacks(clearCopied);
            main.postDelayed(clearCopied, wait);
            // Android stops an app's own timers once a few others were opened; its alarm still comes, up to half a minute later
            getContext().getSystemService(AlarmManager.class).set(AlarmManager.ELAPSED_REALTIME_WAKEUP, SystemClock.elapsedRealtime() + wait, clearAlarm(getContext()));
            call.resolve();
        });
    }

    @PluginMethod
    public void clearCopy(PluginCall call) {
        main.post(() -> {
            clearCopied.run();
            call.resolve();
        });
    }

    private static PendingIntent clearAlarm(Context context) {
        return PendingIntent.getBroadcast(context, 0, new Intent(context, ClearClipboard.class), PendingIntent.FLAG_IMMUTABLE);
    }

    /** Also runs when Android has closed the app since the copy; then it can't compare, only clear. */
    public static class ClearClipboard extends BroadcastReceiver {

        @Override
        public void onReceive(Context context, Intent intent) {
            clear(context);
        }
    }

    private static void clear(Context context) {
        context.getSystemService(AlarmManager.class).cancel(clearAlarm(context));
        ClipboardManager clipboard = context.getSystemService(ClipboardManager.class);
        // Android hides the clipboard from apps in the background, so then it is cleared without looking
        ClipData now = clipboard.getPrimaryClip();
        boolean ours = copied == null || now == null || (now.getItemCount() > 0 && copied.contentEquals(now.getItemAt(0).coerceToText(context)));
        copied = null;
        if (!ours) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) clipboard.clearPrimaryClip();
        else clipboard.setPrimaryClip(ClipData.newPlainText("", ""));
    }
}
