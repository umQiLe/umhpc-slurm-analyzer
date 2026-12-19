package assignmentfop;

import java.io.ByteArrayOutputStream;
import java.io.PrintStream;
import java.nio.file.Path;
import java.time.LocalDate;
import java.util.Arrays;
import java.util.Map;
import java.util.Scanner;
import java.util.TreeMap;

public final class LogAnalysisTest {
    private static int checks;

    public static void main(String[] args) throws Exception {
        LogAnalysis sample = LogAnalysis.read(Path.of("examples/sample.log"));
        check(sample.runtimes().getCount() == 2 && sample.runtimes().getSum() == 6000, "millisecond precision");
        check(sample.errors().equals(Map.of("sample-user", 1L, "(unattributed)", 1L)), "attributed errors");
        check(sample.partitions().equals(Map.of("v100s", 2L, "research", 1L)), "partition groups");
        check(sample.kills().equals(Map.of("42", 1L)), "short UID");
        check(sample.priorities().getCount() == 3 && sample.priorities().getSum() == 80001, "priorities");
        LocalDate jan = LocalDate.of(2024, 1, 31);
        LocalDate feb = jan.plusDays(1);
        check(sample.between(jan, jan).equals(new LogAnalysis.JobCounts(1, 0)), "first day counted once");
        check(sample.between(feb, feb).equals(new LogAnalysis.JobCounts(2, 2)), "independent second query");
        check(sample.between(jan, feb).equals(new LogAnalysis.JobCounts(3, 2)), "both endpoints included");
        check(sample.between(feb.plusDays(1), feb.plusDays(2)).equals(new LogAnalysis.JobCounts(0, 0)),
                "empty date interval");
        check(summary(sample).contains("Average runtime: 0 days 00:00:03.000"), "formatted average");
        check(summary(sample).equals(summary(sample)), "summary is repeatable");
        matching();
        priorities();
        menu(sample);
        charts(sample);
        System.out.println("Passed " + checks + " checks.");
    }

    private static void matching() {
        LogAnalysis data = new LogAnalysis();
        data.accept("[2024-02-30T10:00:00.000] sched: Allocate JobId=1");
        data.accept("[2024-03-01T10:00:00.000] _job_complete: JobId=1 done");
        data.accept("[2024-03-01T10:00:00.000] sched: Allocate JobId=123456");
        data.accept("[2024-03-01T09:59:00.000] _job_complete: JobId=123456 done");
        data.accept("[2024-03-01T10:00:00.005] _job_complete: JobId=23456 done");
        data.accept("[2024-03-01T10:00:00.006] _job_complete: JobId=123456 WEXITSTATUS 0");
        check(data.runtimes().getCount() == 0, "invalid, negative and unmatched events");
        data.accept("[2024-03-01T10:00:00.009] _job_complete: JobId=123456 done");
        data.accept("[2024-03-01T10:00:00.010] _job_complete: JobId=123456 done");
        data.accept("[2024-03-01T10:00:01] sched: Allocate JobId=123456");
        data.accept("[2024-03-01T10:00:02] _job_complete: JobId=123456 done");
        check(data.runtimes().getCount() == 2 && data.runtimes().getSum() == 1009, "one pair per run");
        check(data.allJobs().equals(new LogAnalysis.JobCounts(2, 6)), "event counts independent of matches");
        data.accept("error: sched: Allocate JobId=5 Partition=cpu-epyc user='a.b'");
        check(data.partitions().isEmpty() && data.errors().get("a.b") == 1L, "errors are not allocations");
    }

    private static void priorities() {
        LogAnalysis data = new LogAnalysis();
        String submit = "_slurm_rpc_submit_batch_job: JobId=42 InitPrio=";
        check(summary(data).contains("Average runtime unavailable") && summary(data).contains("Initial priorities: 0"),
                "empty input");
        data.accept(submit + "7");
        check(summary(data).contains("Minimum: 7   Maximum: 7   Mean: 7.00"), "single priority");
        for (long value : new long[]{0, 10000, 10001, 20000, 20001, 30001, 40001, 50001, 60001, 70000, 70001}) {
            data.accept(submit + value);
        }
        data.accept(submit + "99999999999999999999999999");
        check(Arrays.equals(data.priorityBuckets(), new long[]{3, 2, 1, 1, 1, 1, 2, 1}), "priority boundaries");
        check(data.priorities().getCount() == 12, "malformed priority ignored");
    }

    private static String summary(LogAnalysis data) {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        new Main(data, new PrintStream(bytes), false).summary();
        return bytes.toString();
    }

    private static void menu(LogAnalysis data) {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        Main app = new Main(data, new PrintStream(bytes), false);
        app.menu(new Scanner("abc\n4\n2024-02-31\n4\n2024-02-01\n2024-01-31\n"
                + "4\n2024-01-31\n2024-01-31\n4\n2024-02-01\n2024-02-01\n5\n5\n6\n6\n-1\n1\n"));
        String text = bytes.toString();
        check(text.contains("Choose 1 to 6") && text.contains("valid calendar") && text.contains("on or after"),
                "invalid selections and dates");
        check(text.contains("Jobs created: 1") && text.contains("Jobs created: 2"), "repeated ranges");
        check(text.lines().filter(line -> line.contains("Kill requests by UID (total 1)")).count() == 2,
                "repeated UID report");
        check(text.lines().filter(line -> line.contains("Mean: 26667.00")).count() == 2, "repeated priorities");
        check(!text.contains("Matched jobs:"), "exit");
        app.menu(new Scanner("4\n2024-01-31\n"));
        check(bytes.toString().endsWith("End date (yyyy-MM-dd): "), "EOF during date prompt");
    }

    private static void charts(LogAnalysis sample) {
        Map<String, Long> counts = new TreeMap<>();
        for (long i = 1; i <= 20; i++) {
            counts.put("example-" + i, i);
        }
        var chart = Charts.bars("Counts", counts);
        var bars = chart.getCategoryPlot().getDataset();
        check(bars.getColumnCount() == 15 && bars.getValue(0, 0).longValue() == 20, "top bars");
        check(chart.createBufferedImage(760, 480).getWidth() == 760, "render bars");
        check(Charts.partitions("Partitions", sample.partitions()).createBufferedImage(760, 480).getHeight() == 480,
                "render pie");
    }

    private static void check(boolean passed, String description) {
        if (!passed) {
            throw new AssertionError(description);
        }
        checks++;
    }
}
