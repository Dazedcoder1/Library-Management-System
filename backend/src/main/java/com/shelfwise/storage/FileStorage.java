package com.shelfwise.storage;

import java.io.InputStream;
import java.time.Duration;
import java.util.Optional;

/** A place to keep uploaded files under string keys such as {@code covers/12-ab3f.png}. */
public interface FileStorage {

    /** "s3" or "local". */
    String kind();

    /** Where files go, for the admin portal: the bucket or the folder. */
    String location();

    void put(String key, byte[] data, String contentType);

    /** Opens a stored file, or throws {@link StoredFileMissingException}. */
    InputStream open(String key);

    void delete(String key);

    /**
     * A time-limited address that downloads the file straight from the store, or empty when the
     * store can't make one and the server should send the file itself.
     */
    Optional<String> presignedUrl(String key, String downloadName, String contentType, Duration ttl);

    class StoredFileMissingException extends RuntimeException {
        public StoredFileMissingException(String key) {
            super("No stored file " + key);
        }
    }
}
