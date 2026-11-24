import java.io.File;
import java.security.Key;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.security.PrivateKey;
import java.security.cert.Certificate;
import java.security.cert.X509Certificate;
import java.text.SimpleDateFormat;
import java.util.Locale;
import java.util.TimeZone;

/**
 * Verifies an Android release keystore (.jks / PKCS12) and extracts its
 * certificate SHA-1 and SHA-256 fingerprints without printing any secrets.
 *
 * Expected environment variables:
 *   VERIFY_KS_PATH    - Path to the keystore file
 *   VERIFY_STORE_PASS - Keystore password
 *   VERIFY_KEY_ALIAS  - Key alias inside the keystore
 *   VERIFY_KEY_PASS   - Key password (defaults to VERIFY_STORE_PASS if blank)
 */
public class VerifyAndroidKeystore {

    private static String fingerprint(byte[] certBytes, String algorithm) throws Exception {
        MessageDigest md = MessageDigest.getInstance(algorithm);
        byte[] digest = md.digest(certBytes);
        StringBuilder sb = new StringBuilder(digest.length * 3);
        for (int i = 0; i < digest.length; i++) {
            if (i > 0) {
                sb.append(':');
            }
            sb.append(String.format("%02X", digest[i]));
        }
        return sb.toString();
    }

    public static void main(String[] args) {
        String ksPath = System.getenv("VERIFY_KS_PATH");
        String storePass = System.getenv("VERIFY_STORE_PASS");
        String alias = System.getenv("VERIFY_KEY_ALIAS");
        String keyPass = System.getenv("VERIFY_KEY_PASS");

        if (ksPath == null || ksPath.isBlank()) {
            System.err.println("ERROR: VERIFY_KS_PATH is not set.");
            System.exit(1);
        }
        File ksFile = new File(ksPath);
        if (!ksFile.isFile() || ksFile.length() == 0L) {
            System.err.println("ERROR: Keystore file is missing or empty: " + ksPath);
            System.exit(1);
        }
        if (storePass == null || storePass.isEmpty()) {
            System.err.println("ERROR: VERIFY_STORE_PASS is empty.");
            System.exit(1);
        }
        if (alias == null || alias.isBlank()) {
            System.err.println("ERROR: VERIFY_KEY_ALIAS is empty.");
            System.exit(1);
        }
        if (keyPass == null || keyPass.isEmpty()) {
            keyPass = storePass;
        }

        try {
            KeyStore ks = KeyStore.getInstance(ksFile, storePass.toCharArray());

            if (!ks.containsAlias(alias)) {
                System.err.println("ERROR: Keystore does not contain the configured alias '" + alias + "'.");
                System.err.println("Check ANDROID_KEY_ALIAS secret and ensure it matches the keystore.");
                System.exit(1);
            }

            Key key;
            try {
                key = ks.getKey(alias, keyPass.toCharArray());
            } catch (Exception keyEx) {
                System.err.println("ERROR: Failed to unlock private key for alias '" + alias + "'. Check ANDROID_KEY_PASSWORD.");
                System.exit(1);
                return;
            }

            if (!(key instanceof PrivateKey)) {
                System.err.println("ERROR: Alias '" + alias + "' does not contain a PrivateKey entry.");
                System.exit(1);
            }

            Certificate cert = ks.getCertificate(alias);
            if (cert == null) {
                System.err.println("ERROR: No certificate found for alias '" + alias + "'.");
                System.exit(1);
            }

            byte[] encoded = cert.getEncoded();
            String sha1 = fingerprint(encoded, "SHA-1");
            String sha256 = fingerprint(encoded, "SHA-256");

            String validUntil = "unknown";
            String subject = "";
            if (cert instanceof X509Certificate x509) {
                SimpleDateFormat fmt = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.US);
                fmt.setTimeZone(TimeZone.getTimeZone("UTC"));
                validUntil = fmt.format(x509.getNotAfter());
                subject = x509.getSubjectX500Principal().getName();
            }

            System.out.println("STORE_TYPE=" + ks.getType());
            System.out.println("KEY_ALIAS=" + alias);
            System.out.println("SHA1=" + sha1);
            System.out.println("SHA256=" + sha256);
            System.out.println("VALID_UNTIL=" + validUntil);
            System.out.println("SUBJECT=" + subject);
        } catch (Exception ex) {
            System.err.println("ERROR: Failed to load or verify Android keystore. Check ANDROID_KEYSTORE_BASE64 and ANDROID_KEYSTORE_PASSWORD.");
            System.err.println("Details: " + ex.getClass().getSimpleName() + ": " + ex.getMessage());
            System.exit(1);
        }
    }
}
