package com.shelfwise.storage;

import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.Locale;

/** Small helpers for the names of uploaded files. */
public final class FileNames {

    private FileNames() {}

    /** The extension in lower case without the dot, or an empty string. */
    public static String extension(String name) {
        if (name == null) return "";
        int dot = name.lastIndexOf('.');
        return dot < 0 ? "" : name.substring(dot + 1).toLowerCase(Locale.ROOT);
    }

    /** A name that is safe in a storage key: letters, digits, dots, dashes and underscores. */
    public static String safe(String name) {
        String base = name == null ? "file" : name.replace('\\', '/');
        base = base.substring(base.lastIndexOf('/') + 1);
        base = base.replaceAll("[^A-Za-z0-9._-]+", "-").replaceAll("-{2,}", "-").replaceAll("^[-.]+", "");
        if (base.isBlank()) base = "file";
        return base.length() > 120 ? base.substring(base.length() - 120) : base;
    }

    /** A Content-Disposition value that downloads the file under its name. */
    public static String attachment(String name) {
        String ascii = name.replaceAll("[^\\x20-\\x7E]", "_").replace("\"", "'");
        String encoded = URLEncoder.encode(name, StandardCharsets.UTF_8).replace("+", "%20");
        return "attachment; filename=\"" + ascii + "\"; filename*=UTF-8''" + encoded;
    }
}
