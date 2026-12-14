package com.shelfwise.support;

import com.shelfwise.gutenberg.GutenbergClient;

import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;

/** Stands in for Project Gutenberg in tests: texts and catalogue records are whatever a test puts here. */
public class FakeGutenberg implements GutenbergClient {
    public final Map<Integer, String> texts = new ConcurrentHashMap<>();
    public final Map<Integer, String> records = new ConcurrentHashMap<>();
    public final AtomicInteger textCalls = new AtomicInteger();

    public void clear() {
        texts.clear();
        records.clear();
        textCalls.set(0);
    }

    @Override
    public String fetchText(int gutenbergId) {
        textCalls.incrementAndGet();
        return texts.get(gutenbergId);
    }

    @Override
    public String fetchRdf(int gutenbergId) {
        return records.get(gutenbergId);
    }
}
