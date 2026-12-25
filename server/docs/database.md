# Database

WikiVault stores its data in one MariaDB database, named by `DB_NAME`. Without `DB_NAME`, the server runs and translates, but translation history, statistics and cloud files are off.

The server creates the tables itself:

| Table | Contents | Created |
| --- | --- | --- |
| `translate_events` | One row per `/api/translate` request that passed the limit checks | At startup |
| `cite_events` | One row per search for sources (`kind` = `find`), and per report of footnotes saved from one (`save`, same `run_id`) | At startup |
| `stats_access`, `stats_access_log` | Who may see the statistics, and every change to that | On first use |
| `cloud_entries` | Files and folders of the v2 cloud space, private to each wiki user | On first use |

Tables use `utf8mb4`, and times are in UTC. Users in `stats_access` and `cloud_entries` are identified by the central user id of their OAuth login, so a renamed account keeps its access and files.

## Option A: Toolforge ToolsDB (default)

The user and password come from the `[client]` section of `$HOME/replica.my.cnf`, and the host defaults to `tools.db.svc.wikimedia.cloud`.

1. Create the database once. Its name must start with your credential user and `__`:
   ```bash
   sql tools
   MariaDB [(none)]> CREATE DATABASE s12345__wikivault;
   ```

2. Set its name in `.env`:
   ```
   DB_NAME=s12345__wikivault
   ```

`DB_REPLICA_CNF_PATH` sets another location for the credentials file, and `DB_HOST` another host.

## Option B: Your own MariaDB

Create a database and a user with `CREATE`, `SELECT`, `INSERT`, `UPDATE` and `DELETE` on it, then set in `.env`:

```
DB_USE_REPLICA_CNF=false
DB_HOST=db.example.org
DB_PORT=3306
DB_USER=wikivault
DB_PASSWORD=change_me
DB_NAME=wikivault
```

## When the Database Is Unreachable

The server still starts, and translations still run. Statistics and cloud files answer 503 until the database is back.

Events that could not be stored wait in `translate_events.pending.jsonl` and `cite_events.pending.jsonl` (up to 100,000 lines each). They are inserted after the next successful insert, or by a retry every 60 seconds. Warnings go to `log/server.log`.

Do not delete these files, or those ending in `.flushing`, while the server is running.

## Article Counts (Wiki Replicas)

The article counts in the v2 status bar do not come from the database above. They are counted in the Wiki Replicas (`kowiki_p`), always with the credentials in `replica.my.cnf`, even when `DB_USE_REPLICA_CNF=false`.

The replicas can be reached only from Wikimedia Cloud, such as Toolforge. Elsewhere `/api/v2/article-count` answers 503, unless you open an SSH tunnel and point the server to it:

```
WIKI_REPLICA_HOST=127.0.0.1
WIKI_REPLICA_PORT=4711
```
