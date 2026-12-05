# Biometric storage and enrollment

Students may use manual attendance. Self-enrollment requires explicit consent from the linked student account. The app records who gave consent and when. Administrators can also record verified voluntary consent under **Students → Student profile → Biometric authorization**. Birth-date edits do not clear an existing consent record.

The guided camera checks image quality, pose and the configured passive texture-based liveness detector. Automatic capture is opt-in. No presentation-attack resistance has been established. The profile recognition test does not create attendance records. The registration path stores an encrypted numeric template and an image digest. It does not persist the submitted photograph. Profile pictures are a separate, optional, private upload.

## Deployment

1. Generate a dedicated Fernet key using the command in the environment example. Put it in the deployment secret store as `BIOMETRIC_KEY`. All workers accessing the same database need the same key. Back it up independently of the database. Replacing or losing the key makes existing encrypted templates unreadable.
2. Apply the profile schema migration and restart the application with the key. Development and testing can create a private local key in `data/.biometric.key` when no explicit key is configured. Keep this file with the local recovery material. Never commit it.
3. Back up the database through the institutional protected-backup process. Stop attendance workers before converting legacy records. Run `python -m scripts.encrypt_biometric_templates` to count remaining plaintext database rows, then `python -m scripts.encrypt_biometric_templates --apply` during the approved maintenance window. The conversion preserves vectors, verifies existing ciphertext, and replaces the obsolete NumPy cache, if present, with an encrypted archive. Re-running the count should return zero. Remove plaintext copies from exports, backups and edge devices according to institutional retention policy.
4. Restart workers and verify a consented enrollment, recognition, manual attendance and withdrawal. Production writes require the configured encryption key. Legacy rows stay readable until conversion. Dedicated edge synchronization is available only to the existing administrator and operator roles and requires trusted devices and encrypted transport.

Authorized students and administrators can remove templates without changing attendance history. Revocation affects the server gallery. Independently exported copies, offline devices, historic backups and other deployments require separate retention and removal controls.
