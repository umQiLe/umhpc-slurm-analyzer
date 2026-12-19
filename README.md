# UMHPC Slurm log analyzer

Explore a Slurm controller log in a browser, or run the Java 17 console analyzer. Both support the same six reports and process the log on your device.

## Open the dashboard

Open [web/index.html](web/index.html) from a local checkout in a modern browser. Keep the `web` folder together. If you have the packaged ZIP, you can also open `UMHPC-Analyzer.html` by itself. Neither requires Java, a web server or an internet connection.

1. Start with the **Demo** data, or choose **Open log** and select a UTF-8 Slurm controller log. You can also drop one file onto the page. Try [examples/sample.log](examples/sample.log) for a small example.
2. Use the calendar to filter all reports. The endpoints are inclusive. A single date shows hourly activity. For long intervals the chart groups consecutive days.
3. Select **Avg. runtime** for exact durations, median and 95th percentile. Toggle the activity legend or switch to bars to compare counts. Focus the chart and use the arrow keys for exact values.
4. Use **Jobs** to search by ID, filter by partition or status and sort the results. Select a row for the full timestamps. The other tabs show partition counts, initial priorities, errors and kill requests.
5. **Export CSV** saves a report for the selected dates. Exporting the current table includes matching rows across all pages. Select the filename to view import details or return to the demo.

The browser reads a selected file in chunks and retains parsed fields in memory. Reloading resets the session. An unrecognized or unreadable file leaves the previous report in place.

### How date filters work

Each allocation, completion, priority, error, partition and kill request counts on its own log date. An undated attribute counts only in the full range. The Jobs table includes a job when either event is in range. Runtime statistics use completed pairs whose **end** is in range, even if the job began earlier. A start-only or end-only row means the matching event is absent from this log.

## Create a single-file dashboard with Java

The packaged JAR includes the frontend. Use these commands after extracting the ZIP.

```sh
java -jar FOP-Assignment.jar --html dashboard.html
java -jar FOP-Assignment.jar --html sample-report.html examples/sample.log
```

The first command creates a reusable dashboard with synthetic data. The second uses the Java parser to embed the sample's records. Choose a new output filename for each run. The command refuses to replace existing files.

**Keep exported data private.** A generated report with input data contains timestamps, user and job identifiers, partition names and priorities. It omits the original log lines. Keep reports and CSV exports with the same access controls as the log.

## Try the console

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
$src = @('src/assignmentfop/Main.java', 'src/assignmentfop/LogAnalysis.java', 'src/assignmentfop/Charts.java', 'src/assignmentfop/Dashboard.java')
javac -encoding UTF-8 -d out/classes -cp $libs $src
java -cp "out/classes;$libs" assignmentfop.Main --html out/dashboard.html
java -cp "out/classes;$libs" assignmentfop.Main --summary examples/sample.log
java -cp "out/classes;$libs" assignmentfop.Main --no-charts examples/sample.log
```

On macOS or Linux, use a colon as the classpath separator.

```sh
libs='jfreechart-1.0.19.jar:jcommon-1.0.23.jar'
javac -encoding UTF-8 -d out/classes -cp "$libs" src/assignmentfop/Main.java src/assignmentfop/LogAnalysis.java src/assignmentfop/Charts.java src/assignmentfop/Dashboard.java
java -cp "out/classes:$libs" assignmentfop.Main --html out/dashboard.html
java -cp "out/classes:$libs" assignmentfop.Main --summary examples/sample.log
```

When using `javac` directly, run `--html` from the project root so Java can find the `web` assets. NetBeans **Clean and Build** includes these assets in the JAR. The historical `dist/AssignmentFOP.jar` in the repository predates the dashboard.

## Run a console report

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

For the browser parser and Java comparison tests, use Node.js 20 or newer from the project root after compiling the Java classes. No npm packages are required.

```sh
node --test test/web/analyzer.test.js
node test/web/parity.test.js
```

The comparison tests generate synthetic logs in `out/` and check that parsing them in Java and in the browser produces identical records. They also check that the HTML includes the required assets, protects embedded text and refuses to overwrite a file.

The dashboard bundles [Inter](web/fonts/Inter-OFL.txt) under the SIL Open Font License.
