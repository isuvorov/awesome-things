# [1.27.0](https://github.com/isuvorov/awesome-things/compare/v1.26.0...v1.27.0) (2027-01-02)


### Bug Fixes

* **cli:** stop drawing canceled todos as open in lists, show Someday there and on the web pages ([61d503b](https://github.com/isuvorov/awesome-things/commit/61d503b143843234fcab54ac0aa8d4c7e1a31812))


### Features

* **watch:** show Someday and This Evening as what they are, and count canceled apart from done ([a78af6e](https://github.com/isuvorov/awesome-things/commit/a78af6e7a91b53d8b267025ea74b8a21815dc2d2))

# [1.26.0](https://github.com/isuvorov/awesome-things/compare/v1.25.0...v1.26.0) (2026-12-31)


### Features

* **watch:** let work in progress lead in the tab, what waits for you is still named after it ([4cdd82f](https://github.com/isuvorov/awesome-things/commit/4cdd82f50bbaea066ad20a98397d9abc0e6284c6))

# [1.25.0](https://github.com/isuvorov/awesome-things/compare/v1.24.0...v1.25.0) (2026-12-30)


### Features

* **watch:** reload the program in its pane with Ctrl+R, so an open pane picks up a new version ([f646f3c](https://github.com/isuvorov/awesome-things/commit/f646f3c2c23a3bfc2f2056f77276e7b6a8474ce5))

# [1.24.0](https://github.com/isuvorov/awesome-things/compare/v1.23.0...v1.24.0) (2026-12-30)


### Features

* **watch:** name the folder it runs in under the header, brighter when the project is called differently ([8e30d9e](https://github.com/isuvorov/awesome-things/commit/8e30d9e1993873291dee29e93191568dc7a31014))

# [1.23.0](https://github.com/isuvorov/awesome-things/compare/v1.22.1...v1.23.0) (2026-12-30)


### Features

* **watch:** show in the tab whether the agent is working, idle or has nothing left to do ([7c91d0a](https://github.com/isuvorov/awesome-things/commit/7c91d0a52aa246cfd457856239dc2a6d1b07fea9))

## [1.22.1](https://github.com/isuvorov/awesome-things/compare/v1.22.0...v1.22.1) (2026-12-29)


### Bug Fixes

* **watch:** mark the owner's todos with a crown instead of an exclamation mark that opens the shell mode when pasted into Claude Code ([1bcb99c](https://github.com/isuvorov/awesome-things/commit/1bcb99c706db18c53184bc46ba8cd52677e77c60))

# [1.22.0](https://github.com/isuvorov/awesome-things/compare/v1.21.0...v1.22.0) (2026-12-29)


### Features

* **watch:** put a sun in front of a todo that is in Today ([4ff12a7](https://github.com/isuvorov/awesome-things/commit/4ff12a75dd78ee5363198614f9d89cc47bc9d75e))

# [1.21.0](https://github.com/isuvorov/awesome-things/compare/v1.20.0...v1.21.0) (2026-12-29)


### Features

* **watch:** keep a completed todo on screen for an hour and drop the older ones until c ([4a99546](https://github.com/isuvorov/awesome-things/commit/4a99546aeed20b2c1b369670cf8ae1447824e13d))

# [1.20.0](https://github.com/isuvorov/awesome-things/compare/v1.19.0...v1.20.0) (2026-12-29)


### Features

* **watch:** keep the status line empty while all is well and hide completed todos until c ([32cc187](https://github.com/isuvorov/awesome-things/commit/32cc187278bc520f22f3610a4e76e0b39852b8e7))

# [1.19.0](https://github.com/isuvorov/awesome-things/compare/v1.18.0...v1.19.0) (2026-12-29)


### Features

* **watch:** name the first todo that waits for you in the tab title ([3e8be34](https://github.com/isuvorov/awesome-things/commit/3e8be340fc070a2950b587ac6bfd6a4ebacee9b6))

# [1.18.0](https://github.com/isuvorov/awesome-things/compare/v1.17.0...v1.18.0) (2026-12-28)


### Features

* **cli:** colour todo names in watch by state and keep yellow in the status line for the first load only ([f197f8c](https://github.com/isuvorov/awesome-things/commit/f197f8c24a134281a4bbad469c963a1dd50580ca))
* **cli:** show todos put off to a later day in their own watch block, return when in every todo list ([7e8406e](https://github.com/isuvorov/awesome-things/commit/7e8406ef99f6e5ea78e67093595971ba6a1c3696))

# [1.17.0](https://github.com/isuvorov/awesome-things/compare/v1.16.0...v1.17.0) (2026-12-27)


### Bug Fixes

* **applescript:** cache reads and cap how often osascript is launched, so polling panes cannot exhaust WindowServer ports and kill the login session ([eb63451](https://github.com/isuvorov/awesome-things/commit/eb634516f1e2e2365274e4bb7799eb1063ad2a42))


### Features

* **cli:** watch reads from the server in AWESOME_THINGS_MCP_URL when it is set, instead of polling Things3 through the local one ([e5b081c](https://github.com/isuvorov/awesome-things/commit/e5b081c1c142937838d24dba838849d0313558e9))

# [1.16.0](https://github.com/isuvorov/awesome-things/compare/v1.15.0...v1.16.0) (2026-12-25)


### Features

* **cli:** add Tab completion for awesome-things, things and thi in zsh and bash, including the bash 3.2 macOS ships ([69e8e2e](https://github.com/isuvorov/awesome-things/commit/69e8e2e90f96d112000f87928b10fdc41b335f87))
* **cli:** print a Rex init.lua block whose Cmd+Alt+W opens watch beside the current pane, in its folder ([fcf0ae6](https://github.com/isuvorov/awesome-things/commit/fcf0ae602765fd20756a2882071c494c564dceab))
* **cli:** print zsh completion as an fpath file with completion --fpath, for oh-my-zsh setups that run compinit later ([98c2132](https://github.com/isuvorov/awesome-things/commit/98c2132b876144b278050e33b01f04d31b9e56b2))

# [1.15.0](https://github.com/isuvorov/awesome-things/compare/v1.14.0...v1.15.0) (2026-12-24)


### Features

* **cli:** show every project bound to the folder in watch, one block per work, so a life manager running several works from one folder shows them all ([d933488](https://github.com/isuvorov/awesome-things/commit/d9334880287233dc2de05cc344a387ff4aec1c2c))

# [1.14.0](https://github.com/isuvorov/awesome-things/compare/v1.13.0...v1.14.0) (2026-12-24)


### Features

* **cli:** treat the crown tag as waiting for the owner, and watch --tag to see one tag across every project ([322b65f](https://github.com/isuvorov/awesome-things/commit/322b65f8ce99038919ed584f261dd63f2dacb46b))

# [1.13.0](https://github.com/isuvorov/awesome-things/compare/v1.12.0...v1.13.0) (2026-12-24)


### Features

* **cli:** watch with no arguments shows the project of the current folder, bound by a path line in its notes, and waits for it to appear ([843fa02](https://github.com/isuvorov/awesome-things/commit/843fa02eefe562dd52e0ec1b1f764617a20cc608))

# [1.12.0](https://github.com/isuvorov/awesome-things/compare/v1.11.0...v1.12.0) (2026-12-24)


### Features

* **cli:** make watch clickable — a todo opens in Things3, the title opens the project, links from notes open as they are ([7d4990a](https://github.com/isuvorov/awesome-things/commit/7d4990a7bcd8d9e7336f36c54412c92574fbf71d))
* **cli:** name the terminal tab after what watch shows, flag it while todos wait for you, and report them to Rex as blocked ([12b3652](https://github.com/isuvorov/awesome-things/commit/12b365218d4dc3e6a93327a9155001af74be8dd7))

# [1.11.0](https://github.com/isuvorov/awesome-things/compare/v1.10.0...v1.11.0) (2026-12-24)


### Features

* **cli:** put #you todos on top of watch as waiting for you, and mark the #now step ([717ca00](https://github.com/isuvorov/awesome-things/commit/717ca00b5af4b3a9d73212ee0686de3d40c68bf4)), closes [#you](https://github.com/isuvorov/awesome-things/issues/you) [#now](https://github.com/isuvorov/awesome-things/issues/now)
* **cli:** watch a project, area or list live in a terminal pane, read through the local server ([9ffd535](https://github.com/isuvorov/awesome-things/commit/9ffd535557de81214457caf4695e49223ab19a14))

# [1.10.0](https://github.com/isuvorov/awesome-things/compare/v1.9.0...v1.10.0) (2026-12-08)


### Features

* **cloud:** run every operation through Things Cloud without a Mac, and ship a Docker image for it ([1dbc783](https://github.com/isuvorov/awesome-things/commit/1dbc7832c2723068d8b6fde2e0aa44118d30ad3d))

# [1.9.0](https://github.com/isuvorov/awesome-things/compare/v1.8.0...v1.9.0) (2026-11-14)


### Features

* **areas:** create an area with create_area, reusing one with the exact same name ([7af2b3b](https://github.com/isuvorov/awesome-things/commit/7af2b3b2a1cab5811c9e40bcfc0464abd54e2374))
* **web:** render todo notes as markdown with clickable app links like obsidian:// ([bce23f8](https://github.com/isuvorov/awesome-things/commit/bce23f8c719455b3521626331570c309d9439e7a))

# [1.8.0](https://github.com/isuvorov/awesome-things/compare/v1.7.0...v1.8.0) (2026-11-04)


### Bug Fixes

* **projects:** return project tags, find get_project_todos by exact name or id, and refuse blank searches ([dadfd05](https://github.com/isuvorov/awesome-things/commit/dadfd05d50ae2f2f46e7c505ac19fbe8247ea02f))


### Features

* **todos:** get one todo by id with all its fields and share it as a /todo/{id} page ([408b74b](https://github.com/isuvorov/awesome-things/commit/408b74b291c3858c4429b814963654f1a93d3cf2))

# [1.7.0](https://github.com/isuvorov/awesome-things/compare/v1.6.2...v1.7.0) (2026-10-06)


### Bug Fixes

* **daemon:** attribute the launchd job to the launcher app so Login Items shows its icon ([2807c63](https://github.com/isuvorov/awesome-things/commit/2807c636484514385c70c6af8a96e8e66c5298b6))
* **daemon:** reinstall a stale plist on up and never pin a Homebrew Cellar runtime path ([d5210f1](https://github.com/isuvorov/awesome-things/commit/d5210f1382b58c24eaf944a69040d936758d1301))
* **web:** name the pages awesome-things instead of Things3 ([3694c0a](https://github.com/isuvorov/awesome-things/commit/3694c0af0572df2bc85b5545f04c15ce99cf1e52))


### Features

* **config:** read settings from ~/.config/awesome-things/config.json with a published JSON schema ([6331b4a](https://github.com/isuvorov/awesome-things/commit/6331b4a4649c8e9327522809f543fcd69b22e24f))
* **config:** treat _ and // prefixed keys as comments and keep the real config out of tests ([7a6553e](https://github.com/isuvorov/awesome-things/commit/7a6553eb103248a55da0c42b3736ff3f17355512))
* **daemon:** give the awesome-things.app launcher the project icon ([b57846c](https://github.com/isuvorov/awesome-things/commit/b57846c1b2d7d56616a051804ff2eef2a154f22e))
* **daemon:** run through an awesome-things.app launcher so Automation is granted to it, not to bun or node ([71af026](https://github.com/isuvorov/awesome-things/commit/71af026c42164555db1a88d625d6e4af7d6cff95))
* **daemon:** sign the launcher with a keychain certificate so Login Items shows its name and icon ([446cee2](https://github.com/isuvorov/awesome-things/commit/446cee2665590acc050076e797a102ca24ca78a1))
* **server:** log lifecycle events instead of the startup banner when there is no terminal ([b1c13a8](https://github.com/isuvorov/awesome-things/commit/b1c13a83ea7abef41ceeb7ab88a8625611b807b7))

## [1.6.2](https://github.com/isuvorov/awesome-things/compare/v1.6.1...v1.6.2) (2026-10-06)


### Bug Fixes

* **daemon:** make install idempotent, reload through kickstart and drop the legacy log warning ([72c4fa6](https://github.com/isuvorov/awesome-things/commit/72c4fa6e95abbc03950c41dfd25a97a07f31b31d))

## [1.6.1](https://github.com/isuvorov/awesome-things/compare/v1.6.0...v1.6.1) (2026-10-06)


### Bug Fixes

* **daemon:** tell the running daemon from a hand-started server on install and reload it ([f86486c](https://github.com/isuvorov/awesome-things/commit/f86486c1014c1498ba6c662ecc08bd7dda17a5bd))

# [1.6.0](https://github.com/isuvorov/awesome-things/compare/v1.5.0...v1.6.0) (2026-10-06)


### Bug Fixes

* **daemon:** stop daemon logs from always following, and keep colour in the log files ([16bdfb5](https://github.com/isuvorov/awesome-things/commit/16bdfb50d07c14a2fe9610d21a8fad743123e894))


### Features

* **daemon:** move logs to ~/.local/share and add a top-level logs command ([82ab8f0](https://github.com/isuvorov/awesome-things/commit/82ab8f012df2a0e938c20c7ab1d2ea56518d8665))
* **server:** answer uptime probes on /__up and HEAD /health without auth ([99c5b9d](https://github.com/isuvorov/awesome-things/commit/99c5b9d338271075d0350bdbf4aa6e1fc5bd704c))
* **server:** keep probe traffic out of the log and drop the path-token localhost config ([47542ff](https://github.com/isuvorov/awesome-things/commit/47542ff6c731934a9eb9425f9f45388eabd33aba))
* **server:** make a second server run a log reader for the instance that owns the port ([dea2ff9](https://github.com/isuvorov/awesome-things/commit/dea2ff9ee7a36ebc0fb59979cd1e88f2cde1c811))
* **server:** print an MCP config that sends the token as a Bearer header ([cfda2bf](https://github.com/isuvorov/awesome-things/commit/cfda2bfdf8d8a47119ef3e92504d4ab497106682))
* **server:** report the running instance and follow its logs instead of refusing the port ([10b7d16](https://github.com/isuvorov/awesome-things/commit/10b7d1629f0d6cb98e2b42d1e5fb5aaf49e7c3d7))

# [1.5.0](https://github.com/isuvorov/awesome-things/compare/v1.4.0...v1.5.0) (2026-10-03)


### Features

* **daemon:** make the bare daemon command ensure it runs and attach to the logs ([ec5a18f](https://github.com/isuvorov/awesome-things/commit/ec5a18f613168037218bb521a3693f0be740ed1b))

# [1.4.0](https://github.com/isuvorov/awesome-things/compare/v1.3.0...v1.4.0) (2026-10-03)


### Features

* add deamon ([367d0a3](https://github.com/isuvorov/awesome-things/commit/367d0a33077f9337572f34f5d6ff22c0129ef1bf))

# [1.3.0](https://github.com/isuvorov/awesome-things/compare/v1.2.1...v1.3.0) (2026-09-14)


### Features

* **todos:** delete and cancel todos, and accept ids for batch operations ([455b314](https://github.com/isuvorov/awesome-things/commit/455b314928ec1b0d4e188c57e2c61e68b513aabd))

## [1.2.1](https://github.com/isuvorov/awesome-things/compare/v1.2.0...v1.2.1) (2026-09-11)


### Bug Fixes

* **projects:** set the area after creating the project, not inside properties ([374a0dc](https://github.com/isuvorov/awesome-things/commit/374a0dc52f219f5c84871f32d7aa6806744d3460))

# [1.2.0](https://github.com/isuvorov/awesome-things/compare/v1.1.1...v1.2.0) (2026-09-10)


### Features

* **todos:** accept a reminder time in when (YYYY-MM-DD@HH:MM) ([394d033](https://github.com/isuvorov/awesome-things/commit/394d033e42ed1ad3c9a41d6146719ea07d7898ab))
* **todos:** support Things' When date, separate from the deadline ([079c1b9](https://github.com/isuvorov/awesome-things/commit/079c1b9c5c2ce2d2a8561da40a1c20383f00f97a))

## [1.1.1](https://github.com/isuvorov/awesome-things/compare/v1.1.0...v1.1.1) (2026-09-10)


### Bug Fixes

* **things:** attach todos to projects and allow clearing due dates ([cf3e6d3](https://github.com/isuvorov/awesome-things/commit/cf3e6d303bad716a3654bae004ad93e50652d0a4))

# [1.1.0](https://github.com/isuvorov/awesome-things/compare/v1.0.1...v1.1.0) (2026-09-10)


### Bug Fixes

* **applescript:** name the real cause when Things3 terminology is lost ([e7bdd1d](https://github.com/isuvorov/awesome-things/commit/e7bdd1d5a0e1aec7bf9850ed5ad4599939e25f44))
* **things:** stop mangling lists, tags and project todos ([dff78e8](https://github.com/isuvorov/awesome-things/commit/dff78e8d793210da964a02bf7f516dd20cf37f81))


### Features

* **server:** browser sign-in, favicon, masked tokens, env tunnel ([c41ecc6](https://github.com/isuvorov/awesome-things/commit/c41ecc6c9663967afe9f904d0b25502437212deb))
* **types:** case-insensitive enums, richer update_project args ([b4f95f3](https://github.com/isuvorov/awesome-things/commit/b4f95f33f8e1683844bc52145ce3f8788a3726dc))

## [1.0.1](https://github.com/isuvorov/awesome-things/compare/v1.0.0...v1.0.1) (2026-09-10)


### Bug Fixes

* exec spawnOsascript ([c714521](https://github.com/isuvorov/awesome-things/commit/c7145212a1e74cd141502b40c923bdbeed074a9a))

# 1.0.0 (2026-09-10)


### Bug Fixes

* **cli:** use node shebang so npx works without bun ([0329776](https://github.com/isuvorov/awesome-things/commit/03297760940ec270b91fa6e0eebb79a1bac69e18))
* **mcp:** report real package version in serverInfo ([9224156](https://github.com/isuvorov/awesome-things/commit/922415672bdb0d6270fb0e24eb524ec724715fa9))
* **server:** use errorMessage instead of err.message ([54e1256](https://github.com/isuvorov/awesome-things/commit/54e12565781ecd3d803151f796eb177d0c0d8dad))


### Features

* add todo reference and label functions to applescript utility ([ea8a441](https://github.com/isuvorov/awesome-things/commit/ea8a4412b4ec9ec1c53ba0576bf02982a0ad547f))
* **api:** add update_project operation ([981e76e](https://github.com/isuvorov/awesome-things/commit/981e76e748e85f9f70f5700e627e66e907acbfc1))
* **cli:** add info command ([9db4ec7](https://github.com/isuvorov/awesome-things/commit/9db4ec7f9a95005cbd5d3ac9e1e76f77e5fd910f))
* create Awesome swiss knife for Things3 – MCP server for AI, CLI, HTTP API, JS/TS API and Web ([24f739b](https://github.com/isuvorov/awesome-things/commit/24f739be9de052f4c62f2a44a65448f75dff298e))
* enhance todo and project parsing with URL decoding and additional fields ([c1b90a4](https://github.com/isuvorov/awesome-things/commit/c1b90a416a1b36e18cb5c0ffa2ce98b05c77f4fd))
* enhance todo creation with project and area support ([366211c](https://github.com/isuvorov/awesome-things/commit/366211c8a975e0291f60cb49961cbe0214603a79))
* **server:** add error helpers and process guards ([60ba54c](https://github.com/isuvorov/awesome-things/commit/60ba54c5967d5f76d4f48a9a5f55770b799626f4))
* **server:** stateless MCP-over-HTTP transport ([634584d](https://github.com/isuvorov/awesome-things/commit/634584d6a852cfc0b85a760bed290772c21bd936))

# Changelog
