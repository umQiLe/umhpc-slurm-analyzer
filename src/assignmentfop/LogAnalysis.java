package assignmentfop;

import java.io.BufferedReader;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.LongSummaryStatistics;
import java.util.Map;
import java.util.NavigableMap;
import java.util.TreeMap;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Aggregates one chronological Slurm log without retaining its text. */
final class LogAnalysis {
    private static final Pattern STAMP = Pattern.compile("\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(?:\\.\\d{1,9})?");
    private static final Pattern EVENT = Pattern.compile(
            "\\[?(" + STAMP.pattern() + ")\\]?\\s+"
            + "(sched:\\s+Allocate|_job_complete:)\\s+JobId=(\\d+)(?=\\s|$)(?:\\s+(done)\\b)?");
    private static final Pattern PARTITION = Pattern.compile("\\bPartition=([^\\s,]+)");
    private static final Pattern USER = Pattern.compile("\\buser='([^']+)'");
    private static final Pattern KILL = Pattern.compile(
            "\\bREQUEST_KILL_JOB\\s+JobId=\\d+\\s+uid\\s+(\\d+)\\b");
    private static final Pattern PRIORITY = Pattern.compile(
            "_slurm_rpc_submit_batch_job:\\s+JobId=\\d+\\s+InitPrio=(\\d+)\\b");

    private record Allocation(LocalDateTime start, int row) {}
    private final Map<String, Allocation> running = new HashMap<>();
    private final NavigableMap<LocalDate, JobCounts> daily = new TreeMap<>();
    private final Map<String, Long> errors = new TreeMap<>();
    private final Map<String, Long> partitions = new TreeMap<>();
    private final Map<String, Long> kills = new TreeMap<>();
    private final LongSummaryStatistics runtimes = new LongSummaryStatistics();
    private final LongSummaryStatistics priorities = new LongSummaryStatistics();
    private final long[] buckets = new long[8];
    private Details details;

    // Only interactive HTML reports need individual rows. Console reports keep aggregates.
    record Job(String id, String partition, LocalDateTime start, LocalDateTime end) {}
    record Attribute(String group, String value, LocalDateTime time) {}

    static final class Details {
        final List<Job> jobs = new ArrayList<>();
        final List<Attribute> attributes = new ArrayList<>();
        long lines, recognized, undated;
        private long lastRecord;

        void count(LocalDateTime time) {
            if (lastRecord != lines) {
                lastRecord = lines;
                recognized++;
                if (time == null) undated++;
            }
        }

        void attribute(String group, String value, String line) {
            Matcher match = STAMP.matcher(line);
            LocalDateTime time = null;
            if (match.find()) {
                try {
                    time = LocalDateTime.parse(match.group());
                } catch (DateTimeParseException ignored) {
                    // Include undated attributes only in full-range totals.
                }
            }
            count(time);
            attributes.add(new Attribute(group, value, time));
        }
    }

    static LogAnalysis read(Path path) throws IOException {
        return read(path, null);
    }

    static LogAnalysis read(Path path, Details details) throws IOException {
        LogAnalysis analysis = new LogAnalysis();
        analysis.details = details;
        try (BufferedReader reader = Files.newBufferedReader(path)) {
            String line;
            while ((line = reader.readLine()) != null) {
                analysis.accept(line);
            }
        }
        return analysis;
    }

    void accept(String line) {
        if (details != null) details.lines++;
        if (line.contains("error:")) {
            Matcher user = USER.matcher(line);
            String name = user.find() ? user.group(1) : "(unattributed)";
            errors.merge(name, 1L, Long::sum);
            if (details != null) details.attribute("errors", name, line);
            return;
        }
        String group = null;
        if (line.contains("sched") && line.contains("Partition=")) {
            Matcher partition = PARTITION.matcher(line);
            if (partition.find()) {
                group = partitionGroup(partition.group(1));
                partitions.merge(group, 1L, Long::sum);
                if (details != null) details.attribute("partitions", group, line);
            }
        }
        if (line.contains("REQUEST_KILL_JOB")) {
            Matcher kill = KILL.matcher(line);
            if (kill.find()) {
                kills.merge(kill.group(1), 1L, Long::sum);
                if (details != null) details.attribute("kills", kill.group(1), line);
            }
        }
        if (line.contains("InitPrio=")) {
            Matcher priority = PRIORITY.matcher(line);
            if (priority.find()) {
                try {
                    long value = Long.parseLong(priority.group(1));
                    priorities.accept(value);
                    if (details != null) details.attribute("priorities", Long.toString(value), line);
                    // The first bucket includes zero. Exact multiples stay in the lower bucket.
                    int index = (int) Math.min(7, Math.max(0, value - 1) / 10_000);
                    buckets[index]++;
                } catch (NumberFormatException ignored) {
                    // Ignore out-of-range numeric fields in damaged records.
                }
            }
        }
        if (line.contains("Allocate") || line.contains("_job_complete:")) {
            Matcher event = EVENT.matcher(line);
            if (event.find()) {
                boolean start = event.group(2).startsWith("sched:");
                if (start || event.group(4) != null) {
                    try {
                        recordEvent(LocalDateTime.parse(event.group(1)), event.group(3), start, group);
                    } catch (DateTimeParseException ignored) {
                        // An invalid timestamp cannot be assigned to a day or duration.
                    }
                }
            }
        }
    }

    private static String partitionGroup(String name) {
        // Preserve the original combined CPU/GPU categories, including new partitions by name.
        return switch (name) {
            case "cpu-v100s", "gpu-v100s" -> "v100s";
            case "cpu-epyc", "gpu-epyc" -> "epyc";
            case "gpu-k10", "gpu-titan", "cpu-opteron", "gpu-k40c" -> name.substring(4);
            default -> name;
        };
    }

    private void recordEvent(LocalDateTime time, String id, boolean start, String group) {
        daily.merge(time.toLocalDate(), start ? new JobCounts(1, 0) : new JobCounts(0, 1),
                JobCounts::plus);
        if (details != null) details.count(time);
        if (start) {
            running.putIfAbsent(id, new Allocation(time, details == null ? -1 : details.jobs.size()));
            if (details != null) details.jobs.add(new Job(id, group, time, null));
        } else {
            Allocation from = running.get(id);
            if (from != null && !time.isBefore(from.start())) {
                runtimes.accept(Duration.between(from.start(), time).toMillis());
                running.remove(id);
                if (details != null) {
                    Job job = details.jobs.get(from.row());
                    details.jobs.set(from.row(), new Job(id, job.partition(), from.start(), time));
                }
            } else if (details != null) {
                details.jobs.add(new Job(id, null, null, time));
            }
        }
    }

    record JobCounts(long created, long ended) {
        JobCounts plus(JobCounts other) {
            return new JobCounts(created + other.created, ended + other.ended);
        }
    }

    JobCounts between(LocalDate first, LocalDate last) {
        return totals(daily.subMap(first, true, last, true));
    }

    JobCounts allJobs() {
        return totals(daily);
    }

    private static JobCounts totals(Map<LocalDate, JobCounts> days) {
        return days.values().stream().reduce(new JobCounts(0, 0), JobCounts::plus);
    }

    Map<String, Long> errors() { return Collections.unmodifiableMap(errors); }
    Map<String, Long> partitions() { return Collections.unmodifiableMap(partitions); }
    Map<String, Long> kills() { return Collections.unmodifiableMap(kills); }
    long[] priorityBuckets() { return buckets.clone(); }
    LongSummaryStatistics priorities() { return priorities; }
    LongSummaryStatistics runtimes() { return runtimes; }
}
