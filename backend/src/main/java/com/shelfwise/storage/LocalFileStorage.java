package com.shelfwise.storage;

import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.NoSuchFileException;
import java.nio.file.Path;
import java.time.Duration;
import java.util.Optional;

/** Keeps files in a folder on the server. Fine for one server with a lasting disk. */
public class LocalFileStorage implements FileStorage {

    private final Path root;

    public LocalFileStorage(Path root) {
        this.root = root.toAbsolutePath().normalize();
    }

    private Path resolve(String key) {
        Path p = root.resolve(key).normalize();
        if (!p.startsWith(root)) throw new IllegalArgumentException("Bad file key");
        return p;
    }

    @Override
    public String kind() {
        return "local";
    }

    @Override
    public String location() {
        return root.toString();
    }

    @Override
    public void put(String key, byte[] data, String contentType) {
        try {
            Path p = resolve(key);
            Files.createDirectories(p.getParent());
            Path tmp = Files.createTempFile(p.getParent(), ".upload", ".tmp");
            Files.write(tmp, data);
            Files.move(tmp, p, java.nio.file.StandardCopyOption.REPLACE_EXISTING,
                    java.nio.file.StandardCopyOption.ATOMIC_MOVE);
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    @Override
    public InputStream open(String key) {
        try {
            return Files.newInputStream(resolve(key));
        } catch (NoSuchFileException e) {
            throw new StoredFileMissingException(key);
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    @Override
    public void delete(String key) {
        try {
            Files.deleteIfExists(resolve(key));
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    @Override
    public Optional<String> presignedUrl(String key, String downloadName, String contentType, Duration ttl) {
        return Optional.empty();
    }
}
