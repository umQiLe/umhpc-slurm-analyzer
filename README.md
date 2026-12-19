# UMHPC Slurm log analyzer

Analyze a UTF-8 Slurm controller log with a Java 17 console menu, optional desktop charts and a text summary. Each run reads the file once. You can repeat any report without changing its totals.

## Try the sample

Use Java 17 or newer. If you have the packaged ZIP, extract it and run these commands from the extracted folder.

```sh
java -jar FOP-Assignment.jar --summary examples/sample.log
java -jar FOP-Assignment.jar examples/sample.log
```

The sample contains three allocations, two completed jobs and one kill request. The two measured runtimes are 2.250 and 3.750 seconds, so the average is **3.000 seconds**.

## Build from source

The repository includes the two chart libraries. Open the project in NetBeans and use **Clean and Build**, or run these commands with JDK 17 from the project root in PowerShell.

```powershell
$libs = 'jfreechart-1.0.19.jar;jcommon-1.0.23.jar'
$src = @('src/assignmentfop/Main.java', 'src/assignmentfop/LogAnalysis.java', 'src/assignmentfop/Charts.java')
javac -encoding UTF-8 -d out/classes -cp $libs $src
java -cp "out/classes;$libs" assignmentfop.Main --summary examples/sample.log
java -cp "out/classes;$libs" assignmentfop.Main --no-charts examples/sample.log
```

On macOS or Linux, use a colon as the classpath separator.

```sh
libs='jfreechart-1.0.19.jar:jcommon-1.0.23.jar'
javac -encoding UTF-8 -d out/classes -cp "$libs" src/assignmentfop/Main.java src/assignmentfop/LogAnalysis.java src/assignmentfop/Charts.java
java -cp "out/classes:$libs" assignmentfop.Main --summary examples/sample.log
```

## Run a report

Replace `examples/sample.log` with the path to your log. If you omit the path, the program looks for `extracted_log` in the current working directory. The packaged sample ZIP excludes the repository log.

- Select **1–6** for a report or **-1** to exit.
- Use `--summary` to print all reports for the full log and exit. Output includes any usernames and UIDs found in the log.
- Use `--no-charts` for a text-only interactive menu. Charts are also disabled automatically on headless systems.
- Use `--help` for usage. The process returns status 1 for unreadable input and 2 for invalid arguments.

| Menu | How the result is calculated |
| --- | --- |
| 1. Runtime | In file order, pair each numeric job ID's first outstanding allocation with its next valid `done` record. Ignore unmatched events and negative durations. Average the matched intervals to whole milliseconds. |
| 2. Errors | Count each `error:` line once. Lines without a quoted `user='...'` field appear under `(unattributed)`. |
| 3. Partitions | Count scheduler records with a partition. Combine CPU and GPU variants of v100s and epyc. Preserve unfamiliar partition names. |
| 4. Job events | Count allocations and completions separately, including both dates. Use the calendar dates in the log, even when the job crosses midnight. |
| 5. Kill requests | Count `REQUEST_KILL_JOB` records by UID. A request does not establish whether a job was terminated. |
| 6. Priorities | Report minimum, maximum, mean and interval counts. Zero belongs in the first interval. Values above 70,000 have their own interval. |

The parser expects chronological records like those in [the sample](examples/sample.log). It uses local timestamps without a time zone. Summary tables show every category. Horizontal bars show the 15 largest counts when there are more than 15 categories.

## Regression tests

After compiling the application, run the following in PowerShell. The tests use synthetic data and render the charts in memory.

```powershell
javac -encoding UTF-8 -d out/classes -cp "out/classes;$libs" test/assignmentfop/LogAnalysisTest.java
java "-Djava.awt.headless=true" -cp "out/classes;$libs" assignmentfop.LogAnalysisTest
```
