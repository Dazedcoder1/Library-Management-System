package com.shelfwise.config;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.env.EnvironmentPostProcessor;
import org.springframework.core.Ordered;
import org.springframework.core.env.ConfigurableEnvironment;
import org.springframework.core.env.MapPropertySource;

import java.net.URI;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Lets DATABASE_URL hold a connection string as Neon, Supabase or Heroku show it
 * (postgresql://user:password@host/database?sslmode=require) and turns it into the
 * JDBC address, user name and password that Spring expects. A jdbc: address is left alone.
 */
public class DatabaseUrlConverter implements EnvironmentPostProcessor, Ordered {

    @Override
    public void postProcessEnvironment(ConfigurableEnvironment env, SpringApplication app) {
        String raw = env.getProperty("DATABASE_URL");
        Map<String, Object> props = convert(raw);
        if (!props.isEmpty()) {
            env.getPropertySources().addFirst(new MapPropertySource("databaseUrl", props));
        }
    }

    /** Returns the Spring datasource settings for a postgres:// or postgresql:// address, or nothing. */
    static Map<String, Object> convert(String raw) {
        Map<String, Object> props = new LinkedHashMap<>();
        if (raw == null) return props;
        String value = raw.trim();
        if (!value.startsWith("postgres://") && !value.startsWith("postgresql://")) return props;

        URI uri = URI.create(value);
        StringBuilder url = new StringBuilder("jdbc:postgresql://").append(uri.getHost());
        if (uri.getPort() > 0) url.append(':').append(uri.getPort());
        url.append(uri.getRawPath() == null || uri.getRawPath().isEmpty() ? "/" : uri.getRawPath());

        List<String> params = new ArrayList<>();
        boolean hasSsl = false;
        if (uri.getRawQuery() != null) {
            for (String p : uri.getRawQuery().split("&")) {
                if (p.isBlank()) continue;
                String key = p.split("=", 2)[0];
                // The JDBC driver names this one differently and turns it on by itself when the server asks.
                if (key.equals("channel_binding")) continue;
                if (key.equals("sslmode")) hasSsl = true;
                params.add(p);
            }
        }
        if (!hasSsl && !isLocal(uri.getHost())) params.add("sslmode=require");
        if (!params.isEmpty()) url.append('?').append(String.join("&", params));
        props.put("spring.datasource.url", url.toString());

        String userInfo = uri.getRawUserInfo();
        if (userInfo != null) {
            String[] parts = userInfo.split(":", 2);
            props.put("spring.datasource.username", decode(parts[0]));
            if (parts.length > 1) props.put("spring.datasource.password", decode(parts[1]));
        }
        return props;
    }

    private static boolean isLocal(String host) {
        return host == null || host.equals("localhost") || host.equals("127.0.0.1") || host.equals("db");
    }

    private static String decode(String s) {
        return URLDecoder.decode(s, StandardCharsets.UTF_8);
    }

    @Override
    public int getOrder() {
        return Ordered.LOWEST_PRECEDENCE;
    }
}
