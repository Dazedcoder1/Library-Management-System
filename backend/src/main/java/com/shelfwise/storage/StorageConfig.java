package com.shelfwise.storage;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

import java.nio.file.Path;

@Configuration
public class StorageConfig {

    private static final Logger log = LoggerFactory.getLogger(StorageConfig.class);

    @Bean
    public FileStorage fileStorage(StorageProperties props) {
        FileStorage storage = props.useS3()
                ? new S3FileStorage(props)
                : new LocalFileStorage(Path.of(props.localDir() == null || props.localDir().isBlank()
                        ? "./data/files" : props.localDir()));
        log.info("Uploaded files are kept in {} ({}).", storage.location(), storage.kind());
        return storage;
    }
}
