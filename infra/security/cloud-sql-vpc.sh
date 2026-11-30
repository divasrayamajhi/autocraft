#!/usr/bin/env bash
# ============================================================================
# AutoCraft Pro — Tier 3 Infrastructure & Private Network Firewall (GCP VPC)
# Locks down Google Cloud SQL for PostgreSQL so it is NEVER publicly exposed:
#   1. Private Service Access (VPC Peering over RFC1918 10.x.x.x private IPs)
#   2. Disable Public IPv4/IPv6 completely on Cloud SQL (--no-assign-ip)
#   3. Enforce SSL/TLS (sslmode=require) + IAM Database Authentication
#   4. Serverless VPC Access Connector for Cloud Run -> Private Cloud SQL
# ============================================================================
set -euo pipefail

PROJECT_ID="${GCP_PROJECT_ID:?Set GCP_PROJECT_ID before running}"
REGION="${GCP_REGION:-asia-south1}"
VPC_NETWORK="${VPC_NETWORK:-autocraft-prod-vpc}"
SQL_INSTANCE="${CLOUD_SQL_INSTANCE:-autocraft-pro-pg}"
VPC_CONNECTOR="${VPC_CONNECTOR_NAME:-autocraft-vpc-conn}"
CLOUD_RUN_SERVICE="${CLOUD_RUN_SERVICE:-autocraft-pro-api}"
CLOUD_RUN_SA="${CLOUD_RUN_SERVICE_ACCOUNT:?Set CLOUD_RUN_SERVICE_ACCOUNT (e.g. api-sa@project.iam.gserviceaccount.com)}"

echo "1) Creating private VPC & allocating Private Service Access range..."
gcloud compute networks create "${VPC_NETWORK}" \
  --project="${PROJECT_ID}" \
  --subnet-mode=custom || true

gcloud compute addresses create google-managed-services-"${VPC_NETWORK}" \
  --global \
  --purpose=VPC_PEERING \
  --prefix-length=16 \
  --network="projects/${PROJECT_ID}/global/networks/${VPC_NETWORK}" \
  --project="${PROJECT_ID}" || true

gcloud services vpc-peerings connect \
  --service=servicenetworking.googleapis.com \
  --ranges=google-managed-services-"${VPC_NETWORK}" \
  --network="${VPC_NETWORK}" \
  --project="${PROJECT_ID}"

echo "2) Hardening Cloud SQL: Disable Public IP, enforce TLS + IAM DB Auth..."
gcloud sql instances patch "${SQL_INSTANCE}" \
  --project="${PROJECT_ID}" \
  --network="projects/${PROJECT_ID}/global/networks/${VPC_NETWORK}" \
  --no-assign-ip \
  --require-ssl \
  --database-flags=cloudsql.iam_authentication=on,log_connections=on,log_disconnections=on

echo "3) Creating IAM database user for Cloud Run service account..."
gcloud sql users create "${CLOUD_RUN_SA}" \
  --instance="${SQL_INSTANCE}" \
  --type=CLOUD_IAM_SERVICE_ACCOUNT \
  --project="${PROJECT_ID}" || true

echo "4) Creating Serverless VPC Access Connector (10.8.0.0/28)..."
gcloud compute networks vpc-access connectors create "${VPC_CONNECTOR}" \
  --project="${PROJECT_ID}" \
  --region="${REGION}" \
  --network="${VPC_NETWORK}" \
  --range="10.8.0.0/28" || true

echo "5) Binding Cloud Run service to Private VPC egress with SQL_SSL_MODE=require..."
gcloud run services update "${CLOUD_RUN_SERVICE}" \
  --project="${PROJECT_ID}" \
  --region="${REGION}" \
  --vpc-connector="${VPC_CONNECTOR}" \
  --vpc-egress=private-ranges-only \
  --update-env-vars="SQL_SSL_MODE=require,NODE_ENV=production"

echo "Cloud SQL Private VPC + IAM Auth + TLS lockdown completed."
