<p align="center"><img src="frontend/src/assets/repovision-mark.svg" width="64" alt="Repovision logo"></p>
<h1 align="center">Repovision</h1>
<p align="center">Follow a feature across files, understand whole functions, and compare a project with its original.</p>
<p align="center">
  <a href="https://pranav-teja-aluvala.github.io/Repovision/"><img src="docs/buttons/open.svg" width="149" height="38" alt="View showcase"></a>
  <a href="https://github.com/Pranav-Teja-Aluvala/Repovision/releases/tag/v1.0.0"><img src="docs/buttons/download.svg" width="141" height="38" alt="View release"></a>
  <a href="docs/architecture.md"><img src="docs/buttons/architecture.svg" width="181" height="38" alt="View architecture"></a>
</p>

[![Waypoint files and their connected Python symbols in the interactive graph](docs/assets/bubble-map.jpg)](docs/architecture.md#map-views)

[Explore the Waypoint request in your browser](https://pranav-teja-aluvala.github.io/Repovision/waypoint.html)

### Try it locally

From this checkout on Windows with Python 3.11+ and Node.js 22.12+, run `.\start.ps1 -Setup` in PowerShell. Open [Repovision](http://127.0.0.1:8765/) and choose **Try demo → Start reading**. Follow `create_route` into `plan_route`, select the error case to see its source, then switch from **Definition** to **Line**. The sample runs offline after setup.

In **Code map**, choose **Trace** and select any two bubbles to highlight the shortest visible connection. Select a name along the path to inspect its source. In **Advanced**, choose **One step** to isolate a node and its direct neighbors.

For a fork or a recreated project, open the copy and choose [**Review → Original vs copy**](docs/architecture.md#original-vs-copy). Compare with a local folder or a public GitHub repository, even without shared history.

To explore a public GitHub project, enter `owner/repo`. Choose **Revision** to pin a branch, tag, or commit. Pick a commit in **Overview** to review its changes, or open **History** on an indexed file.

[GitHub API integration](docs/architecture.md#github-activity) · [Source reader](docs/architecture.md#reading-a-line) · [Support](.github/SUPPORT.md)

[Download v1.0.0 source](https://github.com/Pranav-Teja-Aluvala/Repovision/archive/refs/tags/v1.0.0.zip) · [Release notes](https://github.com/Pranav-Teja-Aluvala/Repovision/releases/tag/v1.0.0)
