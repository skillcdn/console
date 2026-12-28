import type { BucketConfig } from "../config/config.js";
import type { Logger } from "../logger.js";
import type { BlobStore } from "../ports/blob-store.js";
import { fixedCredentials } from "../ports/credentials.js";
import { createContainerCredentials } from "./container-credentials.js";
import { createS3BlobStore, type S3BlobStore } from "./s3-blob-store.js";
import { systemClock } from "./system-clock.js";

/**
 * The store in the bucket a configuration names (ADR-0016), signed in with the pair it was given
 * or with the platform's own credentials (ADR-0018). One making for a role that serves files and
 * for an operator's word that takes a workspace's away, so that both reach the same objects.
 */
export function createBucketStore(
  bucket: BucketConfig,
  options: {
    readonly logger: Logger;
    readonly userAgent: string;
    /** Where the bytes were kept before the bucket, where they were kept anywhere. */
    readonly before?: BlobStore | undefined;
  },
): S3BlobStore {
  const { logger, userAgent, before } = options;
  return createS3BlobStore({
    endpoint: bucket.endpoint,
    bucket: bucket.bucket,
    region: bucket.region,
    credentials:
      bucket.credentials.kind === "keys"
        ? fixedCredentials({
            accessKeyId: bucket.credentials.accessKeyId,
            secretAccessKey: bucket.credentials.secretAccessKey,
            sessionToken: bucket.credentials.sessionToken,
          })
        : createContainerCredentials({
            url: bucket.credentials.url,
            authorization: bucket.credentials.authorization,
            authorizationFile: bucket.credentials.authorizationFile,
            clock: systemClock,
            logger,
          }),
    keyPrefix: bucket.keyPrefix,
    pathStyle: bucket.pathStyle,
    clock: systemClock,
    logger,
    userAgent,
    before,
  });
}
