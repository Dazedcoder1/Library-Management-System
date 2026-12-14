package com.shelfwise;

import com.shelfwise.config.AppProperties;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.scheduling.annotation.EnableScheduling;

@SpringBootApplication
@EnableScheduling
@EnableConfigurationProperties({AppProperties.class, com.shelfwise.storage.StorageProperties.class})
public class ShelfwiseApplication {
    public static void main(String[] args) {
        SpringApplication.run(ShelfwiseApplication.class, args);
    }
}
