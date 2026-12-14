package com.shelfwise.storage;

import org.springframework.boot.context.properties.ConfigurationProperties;

/** Where uploaded files go. S3 is used when a bucket is set, otherwise a folder on the server. */
@ConfigurationProperties(prefix = "app.storage")
public record StorageProperties(
        String localDir,
        String s3Bucket,
        String s3Region,
        String s3Endpoint,
        String s3AccessKeyId,
        String s3SecretAccessKey,
        boolean s3PathStyle) {

    public boolean useS3() {
        return s3Bucket != null && !s3Bucket.isBlank();
    }
}
