package com.shelfwise.gutenberg;

import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** The parts of a Project Gutenberg catalogue record (pgNNN.rdf) that a library needs. */
public record GutenbergRecord(int id, String title, String subtitle, String authors, String language, String genre,
                              List<String> tags, String description, String coverUrl, boolean text, boolean publicDomain) {

    public String readUrl() {
        return "https://www.gutenberg.org/ebooks/" + id;
    }

    /** Genres in the order they are tried, with the subject words that point to them. Matches scripts/catalog. */
    private static final List<Object[]> GENRES = List.of(
            new Object[] {"Horror", List.of("horror", "ghost stories", "gothic fiction")},
            new Object[] {"Science Fiction", List.of("science fiction")},
            new Object[] {"Fantasy", List.of("fantasy", "fairy tales")},
            new Object[] {"Mystery", List.of("detective and mystery", "mystery fiction")},
            new Object[] {"Thriller", List.of("spy stories", "suspense", "thrillers")},
            new Object[] {"Romance", List.of("love stories", "romance")},
            new Object[] {"Historical Fiction", List.of("historical fiction")},
            new Object[] {"Adventure", List.of("adventure stories", "sea stories", "western stories")},
            new Object[] {"Comics", List.of("comic books", "cartoons", "caricatures")},
            new Object[] {"Children's", List.of("children's literature", "juvenile fiction", "children's stories")},
            new Object[] {"Young Adult", List.of("school stories", "bildungsromans", "coming of age")},
            new Object[] {"Poetry", List.of("poetry")},
            new Object[] {"Drama", List.of("drama", "tragedies", "comedies")},
            new Object[] {"Humor", List.of("humor", "satire", "humorous stories")},
            new Object[] {"Biography", List.of("biography", "autobiographies", "memoirs")},
            new Object[] {"Philosophy", List.of("philosophy", "ethics")},
            new Object[] {"Self-Help", List.of("self-help", "success", "conduct of life")},
            new Object[] {"Business", List.of("economics", "business", "finance")},
            new Object[] {"Programming", List.of("computers", "computer")},
            new Object[] {"Technology", List.of("technology", "engineering", "inventions")},
            new Object[] {"Science", List.of("science", "astronomy", "natural history", "mathematics", "physics", "biology")},
            new Object[] {"History", List.of("history")},
            new Object[] {"Classics", List.of("classics of literature", "best books ever listings", "literature", "english fiction")},
            new Object[] {"Fiction", List.of("fiction", "novels", "short stories")});
    private static final Set<String> NONFICTION = Set.of("Biography", "Philosophy", "Self-Help", "Business",
            "Programming", "Technology", "Science", "History");
    private static final Pattern FICTIONISH = Pattern.compile("\\bfiction\\b|\\bnovels?\\b|stories");

    public static GutenbergRecord parse(String xml) {
        String idText = first(xml, "<pgterms:ebook rdf:about=\"ebooks/(\\d+)\"");
        if (idText == null) return null;
        int id = Integer.parseInt(idText);
        String type = first(xml, "<dcterms:type>[\\s\\S]*?<rdf:value>([^<]*)</rdf:value>");
        String rights = orEmpty(first(xml, "<dcterms:rights>([^<]*)</dcterms:rights>"));
        String rawTitle = orEmpty(first(xml, "<dcterms:title>([\\s\\S]*?)</dcterms:title>"));
        String[] parts = rawTitle.split("[\\r\\n]+|: | ; ", 2);
        String title = clean(parts[0]);
        String subtitle = parts.length > 1 ? clean(parts[1]) : null;
        if (subtitle != null && (subtitle.isEmpty() || subtitle.equals(title))) subtitle = null;

        List<String> people = new ArrayList<>();
        for (String block : all(xml, "<dcterms:creator>([\\s\\S]*?)</dcterms:creator>")) {
            String name = first(block, "<pgterms:name>([^<]*)</pgterms:name>");
            if (name != null) people.add(person(name));
        }
        String authors = people.isEmpty() ? "Anonymous" : String.join(", ", people);

        List<String> languages = all(xml, "<dcterms:language>[\\s\\S]*?<rdf:value[^>]*>([^<]*)</rdf:value>");
        String language = languages.contains("en") ? "English" : languages.isEmpty() ? null : languages.getFirst();

        List<String> subjects = new ArrayList<>();
        for (String block : all(xml, "<dcterms:subject>([\\s\\S]*?)</dcterms:subject>")) {
            if (!block.contains("/LCSH")) continue;
            String v = first(block, "<rdf:value>([^<]*)</rdf:value>");
            if (v != null) subjects.add(v);
        }
        List<String> shelves = new ArrayList<>();
        for (String block : all(xml, "<pgterms:bookshelf>([\\s\\S]*?)</pgterms:bookshelf>")) {
            String v = first(block, "<rdf:value>([^<]*)</rdf:value>");
            if (v != null) shelves.add(v.replaceFirst("(?i)^(Category|Browsing):\\s*", ""));
        }

        Set<String> tags = new LinkedHashSet<>();
        for (String s : subjects) {
            String t = s.split(" -- ")[0].replaceAll("\\(.*?\\)", "").split(",")[0].strip();
            if (!t.isEmpty() && t.length() <= 40) tags.add(t);
            if (tags.size() == 4) break;
        }

        String summary = first(xml, "<pgterms:marc520>([\\s\\S]*?)</pgterms:marc520>");
        if (summary != null) {
            summary = clean(summary.replaceAll("(?i)\\(This is an automatically generated summary\\.\\)", ""));
            if (summary.length() > 3900) summary = summary.substring(0, 3899) + "…";
            if (summary.isEmpty()) summary = null;
        }
        String cover = xml.contains("/cache/epub/" + id + "/pg" + id + ".cover.medium.jpg")
                ? "https://www.gutenberg.org/cache/epub/" + id + "/pg" + id + ".cover.medium.jpg" : null;

        return new GutenbergRecord(id, cut(title, 255), subtitle == null ? null : cut(subtitle, 255), cut(authors, 500),
                language, genreOf(subjects, shelves), List.copyOf(tags), summary, cover,
                type == null || type.equals("Text"),
                !(rights.toLowerCase(Locale.ROOT).contains("copyright") && !rights.toLowerCase(Locale.ROOT).contains("public domain")));
    }

    @SuppressWarnings("unchecked")
    static String genreOf(List<String> subjects, List<String> shelves) {
        for (List<String> list : List.of(subjects, shelves)) {
            String text = String.join(" | ", list).toLowerCase(Locale.ROOT).replaceAll("[-_]+", " ");
            for (Object[] g : GENRES) {
                String genre = (String) g[0];
                boolean hit = ((List<String>) g[1]).stream().anyMatch(text::contains);
                if (hit && !(NONFICTION.contains(genre) && FICTIONISH.matcher(text).find())) return genre;
            }
        }
        return null;
    }

    /** "Doyle, Arthur Conan" becomes "Arthur Conan Doyle". */
    static String person(String name) {
        String n = name.replaceAll("\\s*\\(.*?\\)\\s*", " ").strip();
        String[] parts = n.split(", ");
        return parts.length == 2 ? parts[1] + " " + parts[0] : n;
    }

    private static String first(String text, String regex) {
        Matcher m = Pattern.compile(regex).matcher(text);
        return m.find() ? decode(m.group(1)).strip() : null;
    }

    private static List<String> all(String text, String regex) {
        List<String> out = new ArrayList<>();
        Matcher m = Pattern.compile(regex).matcher(text);
        while (m.find()) out.add(decode(m.group(1)).strip());
        return out;
    }

    private static String decode(String s) {
        Matcher m = Pattern.compile("&(#x[0-9a-fA-F]+|#\\d+|amp|lt|gt|quot|apos);").matcher(s);
        StringBuilder sb = new StringBuilder();
        while (m.find()) {
            String e = m.group(1);
            String r = switch (e) {
                case "amp" -> "&";
                case "lt" -> "<";
                case "gt" -> ">";
                case "quot" -> "\"";
                case "apos" -> "'";
                default -> new String(Character.toChars(e.startsWith("#x")
                        ? Integer.parseInt(e.substring(2), 16) : Integer.parseInt(e.substring(1))));
            };
            m.appendReplacement(sb, Matcher.quoteReplacement(r));
        }
        m.appendTail(sb);
        return sb.toString();
    }

    private static String clean(String s) {
        return s.replaceAll("\\s+", " ").strip();
    }

    private static String orEmpty(String s) {
        return s == null ? "" : s;
    }

    private static String cut(String s, int max) {
        return s.length() <= max ? s : s.substring(0, max - 1) + "…";
    }
}
