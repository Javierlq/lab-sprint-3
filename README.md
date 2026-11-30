# Sprint 3 - Docker y Google Cloud

API REST desarrollada con Node.js y Express, ejecutada localmente con Docker y Docker Compose, y desplegada en Google Cloud Run utilizando Artifact Registry, Secret Manager y una cuenta de servicio dedicada.

## 1. Entorno y autenticación

El laboratorio se realizó desde WSL2 utilizando Warp y Visual Studio Code, en el directorio `validacion-sprints/sprint-3`.

```bash
gcloud auth login
gcloud auth list
gcloud projects list
gcloud config set project javi-sandbox
```

## 2. Desarrollo de la API

```bash
npm init -y
npm install express
code index.js
node --check index.js
PORT=8080 API_KEY=prueba123 node index.js
```

La API utiliza `PORT` para configurar el puerto y `API_KEY` para recibir el secreto sin devolver su contenido. El servidor se inició correctamente en el puerto 8080.

| Método | Endpoint | Función |
|---|---|---|
| GET | `/health` | Verificar disponibilidad |
| GET | `/info` | Obtener nombre, versión y hostname |
| GET | `/secret-check` | Verificar existencia y longitud del secreto |

## 3. Dockerización

```bash
code .dockerignore
code Dockerfile
docker build -t devops-eval:1.0.0 .
docker image ls
```

Se utilizó un Dockerfile multi-stage. Inicialmente ambas etapas utilizaban `node:22-alpine`. Para reducir el tamaño se cambió la etapa final a `alpine:3.24`, copiando el ejecutable de Node.js y las dependencias instaladas con `npm ci --omit=dev`. Se instalaron las bibliotecas de ejecución `libstdc++` y `libatomic` y se creó el usuario no root `node`.

La instalación de dependencias se realiza antes de copiar `index.js` para aprovechar la caché cuando cambia el código. El archivo `.dockerignore` excluye archivos innecesarios del contexto de construcción.

### Prueba del contenedor inicial

```bash
docker run -d --name devops-api -p 127.0.0.1:8080:8080 -e PORT=8080 -e API_KEY=test123 devops-eval:1.0.0
docker container ls
docker logs devops-api
docker exec devops-api whoami
curl -i http://localhost:8080/health
docker stop devops-api
```

La prueba de `/health` devolvió HTTP 200 y `{"status":"ok"}`.

### Tamaño de la imagen

| Métrica | Inicial | Final |
|---|---:|---:|
| Disk Usage | 244 MB | 200 MB |
| Content Size | 62 MB | 53,6 MB |


## 4. Docker Compose

Se configuraron dos servicios (`api` y `mongo`) en `compose.yaml`. La API utiliza la imagen local `devops-eval:1.0.0`, publica el puerto 8080 y recibe un valor de prueba para `API_KEY`. MongoDB utiliza `mongo:6.0`, sin publicar su puerto al host. Ambos servicios comparten una red personalizada y MongoDB utiliza un volumen montado en `/data/db`.

```bash
code compose.yml
mv compose.yml compose.yaml
code compose.yaml
docker compose config
docker compose up -d --build
docker container ls
docker network ls
docker volume ls
docker compose down
```

Se verificó que ambos contenedores estaban en ejecución, con la red `sprint-3_app-network` y el volumen `sprint-3_mongo-data`. MongoDB es un servicio adicional local y no se despliega en Cloud Run. En la sesión registrada no aparece una nueva prueba HTTP durante Compose ni una prueba de persistencia del volumen.

## 5. Artifact Registry

```bash
export PROJECT_ID=$(gcloud config get-value project)
export REGION=us-central1
export REPO=devops-repo
export APP=devops-eval
export VERSION=1.0.0

gcloud services enable artifactregistry.googleapis.com
gcloud artifacts repositories create $REPO --repository-format=docker --location=$REGION
gcloud artifacts repositories list --location=$REGION
gcloud auth configure-docker $REGION-docker.pkg.dev

export IMAGE=${REGION}-docker.pkg.dev/${PROJECT_ID}/${REPO}/${APP}:${VERSION}
docker tag devops-eval:1.0.0 "$IMAGE"
docker push "$IMAGE"
gcloud artifacts docker images list "$REGION-docker.pkg.dev/$PROJECT_ID/$REPO" --include-tags
```

Se creó el repositorio Docker en `us-central1`, se configuraron las credenciales y se publicó la imagen con la etiqueta `1.0.0`.

**Ruta de la imagen:**

```text
us-central1-docker.pkg.dev/javi-sandbox/devops-repo/devops-eval:1.0.0
```

**Digest publicado:**

```text
sha256:87ceff739667534810b7e9b317590aeba86a9292b606148839448142a9f47c31
```

## 6. Secret Manager e IAM

```bash
gcloud services enable secretmanager.googleapis.com iam.googleapis.com
```

Se definió temporalmente la variable `SECRET_VALUE`. Por seguridad, su valor no se reproduce en esta documentación.

```bash
printf '%s' "$SECRET_VALUE" | gcloud secrets create api-key --replication-policy=automatic --data-file=-
unset SECRET_VALUE
gcloud secrets list
gcloud secrets versions list api-key

gcloud iam service-accounts create cloud-run-sa
SA=cloud-run-sa@$PROJECT_ID.iam.gserviceaccount.com
gcloud secrets add-iam-policy-binding api-key --member="serviceAccount:$SA" --role="roles/secretmanager.secretAccessor"
gcloud secrets get-iam-policy api-key
```

Se creó la versión 1 del secreto y se asignó el rol `roles/secretmanager.secretAccessor` directamente sobre `api-key` a la cuenta `cloud-run-sa@javi-sandbox.iam.gserviceaccount.com`, aplicando mínimo privilegio.

## 7. Cloud Run

```bash
gcloud services enable run.googleapis.com

gcloud run deploy devops-eval \
  --image=$IMAGE \
  --region=$REGION \
  --service-account=$SA \
  --set-secrets=API_KEY=api-key:1 \
  --cpu=1 \
  --memory=256Mi \
  --max-instances=2 \
  --min-instances=0 \
  --port=8080 \
  --no-allow-unauthenticated
```

El servicio se desplegó correctamente en la revisión `devops-eval-00001-7dt`, con el 100 % del tráfico asignado.

| Configuración | Valor |
|---|---|
| Región | us-central1 |
| CPU | 1 vCPU |
| Memoria | 256 MiB |
| Puerto | 8080 |
| Mínimo de instancias | 0 |
| Máximo por revisión | 2 |
| Acceso | Autenticado |
| Secreto | API_KEY -> api-key:1 |

Se seleccionó acceso autenticado para restringir las solicitudes mediante IAM, sin incorporar autenticación adicional en Express.

**URL del servicio:**

https://devops-eval-480024682614.us-central1.run.app

## 8. Validación

```bash
export URL=https://devops-eval-480024682614.us-central1.run.app
curl -i "$URL/health"
TOKEN=$(gcloud auth print-identity-token)
curl -i -H "Authorization: Bearer $TOKEN" "$URL/health"
curl -i -H "Authorization: Bearer $TOKEN" "$URL/secret-check"
curl -i -H "Authorization: Bearer $TOKEN" "$URL/info"
```

Resultados registrados:

| Solicitud | HTTP | Respuesta |
|---|---:|---|
| `/health` sin token | 403 | Forbidden |
| `/health` con token | 200 | `{"status":"ok"}` |
| `/secret-check` con token | 200 | `{"secret_loaded":true,"length":9}` |
| `/info` con token | 200 | `{"app":"devops-eval","version":"1.0.0","hostname":"localhost"}` |

## 9. Evidencia de configuración

```bash
gcloud run services describe devops-eval --region=$REGION
```

Extracto de la salida registrada:

```text
Service devops-eval in region us-central1
URL:     https://devops-eval-480024682614.us-central1.run.app
Traffic:
  100% LATEST (currently devops-eval-00001-7dt)
Scaling:     Auto (Min: 0, Max: 5)
  Revision devops-eval-00001-7dt
  Container None
    Image:           us-central1-docker.pkg.dev/javi-sandbox/devops-repo/devops-eval:1.0.0
    Port:            8080
    Memory:          256Mi
    CPU:             1
    Secrets:
      API_KEY        api-key:1
  Service account:   cloud-run-sa@javi-sandbox.iam.gserviceaccount.com
  Scaling:
    Max instances:   2
```

Los comandos se recopilaron del registro de terminal, omitiendo repeticiones, errores de escritura y valores sensibles. Se conservaron los comandos finales funcionales y se identificaron las comprobaciones que no aparecen en el registro.
