package com.shelfwise.gutenberg;

import java.util.ArrayList;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Cleans up a Project Gutenberg plain-text file and finds its chapters. */
public final class GutenbergText {
    private GutenbergText() {}

    public record Chapter(String title, int offset) {}

    private static final Pattern START = Pattern.compile("^\\*\\*\\*\\s*START OF (THE|THIS) PROJECT GUTENBERG.*$",
            Pattern.MULTILINE | Pattern.CASE_INSENSITIVE);
    private static final Pattern END = Pattern.compile("^\\*\\*\\*\\s*END OF (THE|THIS) PROJECT GUTENBERG.*$",
            Pattern.MULTILINE | Pattern.CASE_INSENSITIVE);
    private static final Pattern HEADING = Pattern.compile(
            "^(?:(?:CHAPTER|Chapter|BOOK|Book|PART|Part|ACT|Act|SCENE|Scene|LETTER|Letter|STAVE|Stave|CANTO|Canto)"
                    + "\\s+[\\w.]+.{0,70}|PREFACE|Preface|INTRODUCTION|Introduction|PROLOGUE|Prologue|EPILOGUE|Epilogue|CONCLUSION)\\s*$",
            Pattern.MULTILINE);
    /** Headings closer together than this are a table of contents, not the chapters themselves. */
    private static final int MIN_CHAPTER_CHARS = 600;

    /** The book's own text, without Project Gutenberg's header and licence, with plain line endings. */
    public static String body(String raw) {
        String text = raw.replace("\r\n", "\n").replace('\r', '\n');
        if (!text.isEmpty() && text.charAt(0) == '﻿') text = text.substring(1);
        Matcher start = START.matcher(text);
        if (start.find()) text = text.substring(start.end());
        Matcher end = END.matcher(text);
        if (end.find()) text = text.substring(0, end.start());
        return text.strip() + "\n";
    }

    public static List<Chapter> chapters(String body) {
        List<Chapter> found = new ArrayList<>();
        Matcher m = HEADING.matcher(body);
        while (m.find()) {
            int at = m.start();
            boolean blankBefore = at == 0 || (at >= 2 && body.charAt(at - 1) == '\n' && body.charAt(at - 2) == '\n');
            if (blankBefore) found.add(new Chapter(m.group().strip(), at));
        }
        List<Chapter> chapters = new ArrayList<>();
        for (int i = 0; i < found.size(); i++) {
            int next = i + 1 < found.size() ? found.get(i + 1).offset() : body.length();
            if (next - found.get(i).offset() >= MIN_CHAPTER_CHARS) chapters.add(found.get(i));
        }
        return chapters.size() > 400 ? chapters.subList(0, 400) : chapters;
    }
}
