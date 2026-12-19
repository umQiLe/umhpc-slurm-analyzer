package assignmentfop;

import java.awt.GraphicsEnvironment;
import java.io.IOException;
import java.io.PrintStream;
import java.nio.file.FileAlreadyExistsException;
import java.nio.file.InvalidPathException;
import java.nio.file.Path;
import java.time.Duration;
import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.Locale;
import java.util.LongSummaryStatistics;
import java.util.Map;
import java.util.Scanner;

public final class Main {
    private static final String USAGE = """
            Usage: java assignmentfop.Main [--summary] [--no-charts] [log-file]
                   java assignmentfop.Main --html output.html [log-file]
              log-file      UTF-8 Slurm log (default: extracted_log)
              --html        Create an offline dashboard with parsed records and identifiers.
                            Without a log, create a demo dashboard. Never overwrite an existing file.
              --summary     Print all six reports once and exit without charts
              --no-charts   Use the interactive menu without chart windows
              --help        Show this help""";
    private static final String MENU = """

            UMHPC  |  Slurm log analysis
              1   Average job runtime
              2   Errors by user
              3   Jobs by partition
              4   Jobs created and ended in a date range
              5   Kill requests by user ID
              6   Initial priority distribution
             -1   Exit""";

    private final LogAnalysis data;
    private final PrintStream out;
    private final boolean charts;

    Main(LogAnalysis data, PrintStream out, boolean charts) {
        this.data = data;
        this.out = out;
        this.charts = charts;
    }

    public static void main(String[] args) {
        if (args.length > 0 && args[0].equals("--html")) {
            if (args.length < 2 || args.length > 3 || args[1].startsWith("-")
                    || (args.length == 3 && args[2].startsWith("-"))) {
                System.err.println(USAGE);
                System.exit(2);
            }
            try {
                Dashboard.write(Path.of(args[1]), args.length == 3 ? Path.of(args[2]) : null);
                System.out.println("Created " + args[1]);
                if (args.length == 3) System.out.println("This report includes log identifiers. Keep it private.");
            } catch (FileAlreadyExistsException ex) {
                System.err.println("Output already exists. Choose a new filename.");
                System.exit(1);
            } catch (IOException | InvalidPathException ex) {
                System.err.println("Could not create dashboard. " + ex.getMessage());
                System.exit(1);
            }
            return;
        }
        boolean summary = false;
        boolean charts = true;
        String file = null;
        for (String arg : args) {
            switch (arg) {
                case "--help" -> {
                    System.out.println(USAGE);
                    return;
                }
                case "--summary" -> summary = true;
                case "--no-charts" -> charts = false;
                default -> {
                    if (arg.startsWith("-") || file != null) {
                        System.err.println(USAGE);
                        System.exit(2);
                    }
                    file = arg;
                }
            }
        }

        String input = file == null ? "extracted_log" : file;
        try {
            LogAnalysis data = LogAnalysis.read(Path.of(input));
            Main app = new Main(data, System.out, charts && !summary && !GraphicsEnvironment.isHeadless());
            if (summary) {
                app.summary();
            } else {
                app.menu(new Scanner(System.in));
            }
        } catch (IOException | InvalidPathException ex) {
            System.err.println("Cannot read log '" + input + "'. Check the path, permissions and UTF-8 encoding.");
            System.exit(1);
        }
    }

    void menu(Scanner in) {
        while (true) {
            out.println(MENU);
            out.print("Choice: ");
            if (!in.hasNextLine()) {
                return;
            }
            switch (in.nextLine().trim()) {
                case "-1" -> { return; }
                case "1" -> runtime();
                case "2" -> breakdown("Errors by user", data.errors(), false);
                case "3" -> breakdown("Jobs by partition", data.partitions(), true);
                case "4" -> {
                    if (!dateRange(in)) {
                        return;
                    }
                }
                case "5" -> breakdown("Kill requests by UID", data.kills(), false);
                case "6" -> priorities();
                default -> out.println("Choose 1 to 6, or -1 to exit.");
            }
        }
    }

    void summary() {
        out.println("UMHPC  |  Slurm log summary");
        runtime();
        breakdown("Errors by user", data.errors(), false);
        breakdown("Jobs by partition", data.partitions(), true);
        jobCounts("All dates", data.allJobs());
        breakdown("Kill requests by UID", data.kills(), false);
        priorities();
    }

    private void runtime() {
        LongSummaryStatistics times = data.runtimes();
        out.println("\nMatched jobs: " + times.getCount());
        if (times.getCount() == 0) {
            out.println("Average runtime unavailable. No matching start and completion.");
            return;
        }
        Duration avg = Duration.ofMillis(times.getSum() / times.getCount());
        out.printf(Locale.ROOT, "Average runtime: %d days %02d:%02d:%02d.%03d%n",
                avg.toDays(), avg.toHoursPart(), avg.toMinutesPart(), avg.toSecondsPart(), avg.toMillisPart());
    }

    private void breakdown(String title, Map<String, Long> counts, boolean pie) {
        long total = counts.values().stream().mapToLong(Long::longValue).sum();
        out.printf("%n%s (total %d)%n", title, total);
        counts.entrySet().stream().sorted(Map.Entry.<String, Long>comparingByValue().reversed())
                .forEach(entry -> out.printf("  %-24s %d%n", entry.getKey(), entry.getValue()));
        if (charts && total > 0) {
            Charts.show(title, counts, pie);
        }
    }

    // Return false if the input stream ends during either prompt.
    private boolean dateRange(Scanner in) {
        try {
            out.print("Start date (yyyy-MM-dd): ");
            if (!in.hasNextLine()) {
                return false;
            }
            LocalDate first = LocalDate.parse(in.nextLine().trim());
            out.print("End date (yyyy-MM-dd): ");
            if (!in.hasNextLine()) {
                return false;
            }
            LocalDate last = LocalDate.parse(in.nextLine().trim());
            if (last.isBefore(first)) {
                out.println("End date must be on or after the start date.");
                return true;
            }
            jobCounts(first + " through " + last, data.between(first, last));
        } catch (DateTimeParseException ex) {
            out.println("Enter a valid calendar date in yyyy-MM-dd format.");
        }
        return true;
    }

    private void jobCounts(String period, LogAnalysis.JobCounts counts) {
        out.println("\n" + period);
        out.println("Jobs created: " + counts.created());
        out.println("Jobs ended:   " + counts.ended());
        if (charts && counts.created() + counts.ended() > 0) {
            Charts.show("Job events, " + period,
                    Map.of("Created", counts.created(), "Ended", counts.ended()), false);
        }
    }

    private void priorities() {
        LongSummaryStatistics stats = data.priorities();
        out.println("\nInitial priorities: " + stats.getCount());
        if (stats.getCount() == 0) {
            return;
        }
        out.printf(Locale.ROOT, "Minimum: %d   Maximum: %d   Mean: %.2f%n",
                stats.getMin(), stats.getMax(), stats.getAverage());
        long[] buckets = data.priorityBuckets();
        for (int i = 0; i < buckets.length - 1; i++) {
            int lower = i == 0 ? 0 : i * 10_000 + 1;
            out.printf("  %5d - %5d   %d%n", lower, (i + 1) * 10_000, buckets[i]);
        }
        out.printf("  Above 70000   %d%n", buckets[buckets.length - 1]);
    }
}
