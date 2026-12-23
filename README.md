# MMM-Speedtest-BODK

## Description

A MagicMirror² module displaying download and upload speeds in Mbit/s, ping in milliseconds, and the actual test server name and location. Show numbers, a bar or line chart, or both. The compact chart retains the latest 24 successful measurements by default, with the oldest on the left. Each measurement pairs a blue download bar with a green upload bar on one automatic scale with a visible maximum. Hover over a pair for its time, both speeds and server. Upload bars can appear small when download speeds are much higher.

Each instance waits at least one hour between actual starts, including after failures. There are no extra retries. The server stores the last start per instance in `data/starts.json` across restarts. Instances share one test slot. After each successful test, the server saves the last 24 results per instance by default in `data/history.json`. MagicMirror² restores them at startup using the same module identifier. Failed tests and downtime can make these results span more than 24 hours. Keep the module's `data/` directory writable and persistent.

Not yet validated on a Raspberry Pi.

### Preview

The [browser preview](docs/preview.html) shows the compact combined chart after 24 successful measurements using fictional data. Blue bars show download speed and green bars show upload speed on a shared scale, with the oldest measurement on the left. English is the default language. Open the file locally; no backend or speed test is started.

![Default module display with one combined download and upload chart for 24 fictional measurements](docs/images/default-24-measurements.png)

## Requirements

- MagicMirror² with Node.js 22 or newer supported by your MagicMirror² release.
- Internet access and tar on Linux. On Linux ARM64, ARM hard-float and x64, npm install reuses an existing Ookla CLI on PATH or downloads the official Ookla CLI 1.2.0 into .tools/ookla and verifies its SHA-256 before extraction. No sudo or system package changes are needed.
- On other platforms install [Ookla Speedtest CLI](https://www.speedtest.net/apps/cli) manually. Python speedtest-cli is incompatible. Review Ookla's terms before use.

## Installation

Run these commands on the device hosting MagicMirror²:

```sh
cd ~/MagicMirror/modules
git clone https://github.com/BravoOscarDK/MMM-Speedtest-BODK.git
cd MMM-Speedtest-BODK
npm install
```

### First run

As the MagicMirror service user, run this once in the module directory to review the license and privacy prompts and start a real bandwidth test:

```sh
npm run setup
```

Terms are never accepted automatically. The default speedtestPath selects the local binary first, then PATH. For a custom binary use `SPEEDTEST_SKIP_INSTALL=1 npm install`, set speedtestPath to its absolute path and run that binary manually instead of npm run setup.

## Configuration

Add to the `modules` array in `~/MagicMirror/config/config.js`:

```js
{
  module: "MMM-Speedtest-BODK",
  position: "top_right",
  header: "Internet speed",
  config: {
    language: "en",
    updateInterval: 60 * 60 * 1000,
    historyLength: 24,
    showValues: true,
    showGraph: "bar"
  }
},
```

| Option | Default | Description |
| --- | --- | --- |
| `language` | `"en"` | English or Danish; independent of global language |
| `updateInterval` | `3600000` | Interval in milliseconds between actual starts (values below one hour are raised to one hour); integer 60000–2147483647 |
| `historyLength` | `24` | Number of successful results to retain; integer 1–168 |
| `showValues` | `true` | Download and upload numbers |
| `showGraph` | `"bar"` | Choose `"off"`, `"bar"` or `"line"`. Legacy `true` and `false` select bars and off. |
| `showPing` | `true` | Latest ping |
| `showServer` | `true` | Actual server name and location |
| `showLastUpdate` | `true` | Latest successful measurement time |
| `showNextTest` | `true` | Scheduled next test time; may wait for another instance |
| `serverId` | `""` | Automatic selection; set a numeric Ookla server ID to select one explicitly |
| `speedtestPath` | `"speedtest"` | Executable name or absolute path; no shell arguments |
| `testTimeout` | `120000` | Process timeout in milliseconds; integer 1000–600000 |
| `width` | `"360px"` | Module CSS width |
| `animationSpeed` | `300` | DOM transition duration in milliseconds |

Set `showValues: true, showGraph: "off"` for numbers only or `showValues: false, showGraph: "bar"` for charts. Ping and server are controlled independently. Use `speedtest --servers` to discover available server IDs. Availability and automatic selection can change; the displayed server always comes from the completed test.

Twenty-four hourly measurements represent roughly one day; they are a count of measurements, not fixed hourly buckets. Tests take time and failures can leave gaps. Each speed test uses substantial bandwidth and can temporarily affect other traffic. Ethernet, Wi-Fi, CPU and server capacity can limit the observed result.

### Line chart

Set `showGraph: "line"` in the module config to plot both speeds on the same scale. The first reading appears as a dot. Hover over each measurement for details.

![Line chart with 24 fictional measurements](docs/images/line.png)

### Custom CSS

Download and upload share the first row. Ping and server share the second. Last test and next test share one row below the chart. Long server names wrap within their field. Increase `width` for larger fonts or very high speeds.

Copy any of these examples into `~/MagicMirror/css/custom.css`. The two color variables apply to the readings, legend, bars and lines.

```css
.MMM-Speedtest-BODK .speedtest-bodk {
  width: 420px;
  --speedtest-download: #70dcff;
  --speedtest-upload: #ffcb70;
}

/* Emphasize the numbers and soften the labels and units. */
.speedtest-bodk .speedtest-speeds .speedtest-value { font-size: 19px; }
.speedtest-bodk .speedtest-field .speedtest-label { opacity: 0.85; }
.speedtest-bodk .speedtest-field .speedtest-unit { font-size: 12px; }
.speedtest-bodk .speedtest-ping .speedtest-value { color: white; }
.speedtest-bodk .speedtest-server .speedtest-value { font-style: italic; }

/* Adjust spacing, chart and timestamps. */
.speedtest-bodk .speedtest-row { margin: 3px 0; }
.speedtest-bodk .speedtest-chart { height: 90px; gap: 5px; }
.speedtest-bodk .speedtest-bar { border-radius: 3px 3px 0 0; }
.speedtest-bodk .speedtest-line { stroke-width: 3; }
.speedtest-bodk .speedtest-times { font-size: 12px; }
.speedtest-bodk .speedtest-updated,
.speedtest-bodk .speedtest-next { color: #999; }
```

| Area | CSS selectors |
| --- | --- |
| Status and rows | `.speedtest-status`, `.speedtest-row`, `.speedtest-speeds`, `.speedtest-details` |
| Fields | `.speedtest-field`, `.speedtest-download`, `.speedtest-upload`, `.speedtest-ping`, `.speedtest-server` |
| Text within a field | `.speedtest-label`, `.speedtest-value`, `.speedtest-unit` |
| Chart text | `.speedtest-history`, `.speedtest-legend`, `.speedtest-scale`, `.speedtest-timeline` |
| Chart, measurement pair and individual bar | `.speedtest-chart`, `.speedtest-slot`, `.speedtest-bar` |
| Line chart | `.speedtest-lines`, `.speedtest-line` |
| Test times | `.speedtest-times`, `.speedtest-updated`, `.speedtest-next` |

## Language

English is the default. Set `language: "da"` for Danish. Regional codes such as `da-DK` are supported; unsupported languages, empty language values and missing translation keys fall back to English. Custom headers and upstream server names are preserved. Test times and chart tooltips use a 24-hour clock in both languages. Dates and numbers use the module locale without changing global state.

## Updating

Run these commands in the module directory:

```sh
cd ~/MagicMirror/modules/MMM-Speedtest-BODK
git pull --ff-only
npm install
```

Restart MagicMirror² using your normal startup method.

## Troubleshooting

- **Test limit reached:** Ookla has limited requests. The module waits for the next scheduled test without an extra retry.
- **Test failed:** read the MagicMirror² server log. Run the CLI command manually under the service user; verify license initialization, network access and server availability.
- **CLI not found:** run npm run setup in the module directory and configure its absolute path if the service PATH differs from your terminal.
- **Invalid configuration:** check the ranges in the table; intervals are milliseconds.
- **Old numbers after a failure:** previous successful results remain visible with an error status. Failed tests are not inserted as zero-speed bars.
- **Changing servers:** automatic selection may choose a different server. Set `serverId` for more consistent comparisons.
- **Hidden module:** tests continue in the background while hidden and use bandwidth. Resuming restores the current schedule and history.

## Validation

```sh
npm install
npm test
npm run check
```

Automated tests mock CLI execution and scheduling and exercise result conversion, configuration, localization and display. They do not measure an internet connection or validate Linux/Raspberry Pi hardware. Validate real CLI operation, service-user permissions and display on the target device before relying on results.

## License

MIT; see [LICENSE](LICENSE). Ookla Speedtest CLI is separate software subject to its own terms and is not bundled.
