# sommon.cloud

Personal CV website of Sommon Klumsathian, MGenCouns, MHGSA.

- `index.html`: the whole site (single file).
- `docker-compose.yml`: nginx container behind Traefik on the VPS. It downloads `index.html` from this repo when it starts, so restart the container to publish a new version.
