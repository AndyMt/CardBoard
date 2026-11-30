# CardBoard

## Overview

A collaborative web application for managing cards and groups on a shared board. Users can:

- Add cards and groups.
- Drag and drop cards between groups.
- Have cards and groups managed in a model
- Place elements from the model into different views
- create connectors/flows between cards.
- Import/export data via CSV or SysMLv2.
- Collaborate in real-time with others.

Uses JSON for persistence.

## Deployment

```bash
docker pull ghcr.io/andymt/cardboard:latest
```

Or with docker compose:

```yaml
services:
  app:
    image: ghcr.io/andymt/cardboard:latest
    container_name: cardboard
    ports:
      - "8080:8080"
    volumes:
      - ./data:/app/data
```
