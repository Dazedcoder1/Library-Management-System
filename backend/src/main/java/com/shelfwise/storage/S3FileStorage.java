package com.shelfwise.storage;

import software.amazon.awssdk.auth.credentials.AwsBasicCredentials;
import software.amazon.awssdk.auth.credentials.AwsCredentialsProvider;
import software.amazon.awssdk.auth.credentials.DefaultCredentialsProvider;
import software.amazon.awssdk.auth.credentials.StaticCredentialsProvider;
import software.amazon.awssdk.core.sync.RequestBody;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.S3Configuration;
import software.amazon.awssdk.services.s3.model.GetObjectRequest;
import software.amazon.awssdk.services.s3.model.NoSuchKeyException;
import software.amazon.awssdk.services.s3.presigner.S3Presigner;

import java.io.InputStream;
import java.net.URI;
import java.time.Duration;
import java.util.Optional;

/**
 * Keeps files in an S3 bucket. Works with AWS and S3-compatible services (Cloudflare R2, MinIO,
 * Supabase Storage) through {@code S3_ENDPOINT}. Downloads go straight from the bucket through
 * presigned links, so the bucket can stay private.
 */
public class S3FileStorage implements FileStorage, AutoCloseable {

    private final S3Client s3;
    private final S3Presigner presigner;
    private final String bucket;
    private final String endpoint;

    public S3FileStorage(StorageProperties p) {
        this.bucket = p.s3Bucket().trim();
        this.endpoint = blankToNull(p.s3Endpoint());
        Region region = Region.of(p.s3Region() == null || p.s3Region().isBlank() ? "us-east-1" : p.s3Region().trim());
        AwsCredentialsProvider credentials = blankToNull(p.s3AccessKeyId()) != null
                ? StaticCredentialsProvider.create(AwsBasicCredentials.create(p.s3AccessKeyId().trim(),
                        p.s3SecretAccessKey() == null ? "" : p.s3SecretAccessKey().trim()))
                : DefaultCredentialsProvider.builder().build();
        S3Configuration config = S3Configuration.builder().pathStyleAccessEnabled(p.s3PathStyle()).build();

        var client = S3Client.builder().region(region).credentialsProvider(credentials).serviceConfiguration(config);
        var pre = S3Presigner.builder().region(region).credentialsProvider(credentials).serviceConfiguration(config);
        if (endpoint != null) {
            client.endpointOverride(URI.create(endpoint));
            pre.endpointOverride(URI.create(endpoint));
        }
        this.s3 = client.build();
        this.presigner = pre.build();
    }

    private static String blankToNull(String s) {
        return s == null || s.isBlank() ? null : s.trim();
    }

    @Override
    public String kind() {
        return "s3";
    }

    @Override
    public String location() {
        return endpoint == null ? "s3://" + bucket : bucket + " at " + endpoint;
    }

    @Override
    public void put(String key, byte[] data, String contentType) {
        s3.putObject(b -> b.bucket(bucket).key(key).contentType(contentType), RequestBody.fromBytes(data));
    }

    @Override
    public InputStream open(String key) {
        try {
            return s3.getObject(GetObjectRequest.builder().bucket(bucket).key(key).build());
        } catch (NoSuchKeyException e) {
            throw new StoredFileMissingException(key);
        }
    }

    @Override
    public void delete(String key) {
        s3.deleteObject(b -> b.bucket(bucket).key(key));
    }

    @Override
    public Optional<String> presignedUrl(String key, String downloadName, String contentType, Duration ttl) {
        var url = presigner.presignGetObject(r -> r.signatureDuration(ttl).getObjectRequest(g -> {
            g.bucket(bucket).key(key);
            if (contentType != null) g.responseContentType(contentType);
            if (downloadName != null) g.responseContentDisposition(FileNames.attachment(downloadName));
        })).url();
        return Optional.of(url.toString());
    }

    @Override
    public void close() {
        s3.close();
        presigner.close();
    }
}
