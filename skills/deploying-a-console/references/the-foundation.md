# Phase 3: the foundation, command by command

The zone, the network, the database, the bucket, the image repository, the logs, the roles, the cluster, the tunnel, the hostname and its rules, the parameters.
The shell is set as resources.md "Conventions" says: the profile, the region, `cf`, `set_secret` and the ids of `scratch/notes.md`.

## The zone, first

Not on Cloudflare yet, and not made in phase 1: `cf /zones -X POST --data '{"name":"<domain>","account":{"id":"'$CF_ACCOUNT'"},"type":"full"}' > scratch/zone.json`, then `ZONE=$(jq -r .result.id scratch/zone.json)`, and the nameservers are `jq -r '.result.name_servers[]' scratch/zone.json`.
Before the nameservers change, the zone must carry what the domain serves already (its site, its mail), or that stops working at the switch:
`cf "/zones/$ZONE/dns_records/scan" -X POST` has Cloudflare find the common records and add them (checked 2026-10), `cf "/zones/$ZONE/dns_records" | jq -r '.result[] | "\(.type) \(.name) \(.content)"'` lists what the zone now has, and the list goes to the person with the nameserver steps:
"Compare this with the DNS page at your registrar and send me anything that is missing", each missing one added with `cf "/zones/$ZONE/dns_records" -X POST --data '{"type":"<MX | A | CNAME | TXT>","name":"<name>","content":"<value>","priority":<MX only>,"ttl":1}'`.
Each record the scan added is checked for `proxied` (`cf "/zones/$ZONE/dns_records" | jq -r '.result[] | "\(.id) \(.name) \(.proxied)"'`): a record of the organization's site or mail is set `"proxied":false` (`cf "/zones/$ZONE/dns_records/<id>" -X PATCH --data '{"proxied":false}'`), so that it comes over as it is and nothing of the site passes through Cloudflare until the person asks for that;
and the zone's SSL mode (`cf "/zones/$ZONE/settings/ssl"`) is read and said at the plan, since a site proxied later needs `full` or `strict` to keep serving its own certificate.
The answer's `name_servers` go to the person with the steps for their registrar (access.md "The domain"), the run goes on, and the hostname answers once `cf "/zones?name=<domain>"` says `"status": "active"`.
A domain to buy: `cf "/accounts/$CF_ACCOUNT/registrar/domain-search?q=<words>"` to find one, `cf "/accounts/$CF_ACCOUNT/registrar/domain-check" -X POST --data '{"domains":["<domain>"]}'` for the live price, the checkpoint with the price and the renewal, then `cf "/accounts/$CF_ACCOUNT/registrar/registrations" -X POST --data '{"domain_name":"<domain>"}'`;
a `202` is polled at `.../registrations/<domain>/registration-status`.
Buying through the API was in beta when checked (2026-10) and is not open to every account: `extension_not_supported_via_api`, a `404` or a route error means the person buys in the dashboard (Domain Registration, Register Domains), with the price in front of them there.
A bought domain's zone is active at once, and `ZONE` is read as above.

## The network

No default VPC (phase 1 found `None`): `aws ec2 create-default-vpc` first, free of charge, then its subnets as phase 1 reads them.

```sh
VPC=<vpc>; SUBNETS=<subnet ids, comma-separated>
TASKS_SG=$(aws ec2 create-security-group --group-name console-tasks --description "console tasks: no inbound" --vpc-id $VPC --query GroupId --output text)
DB_SG=$(aws ec2 create-security-group --group-name console-db --description "console database: from the tasks only" --vpc-id $VPC --query GroupId --output text)
aws ec2 authorize-security-group-ingress --group-id $DB_SG --protocol tcp --port 5432 --source-group $TASKS_SG
```

A new group allows all egress and no ingress; the tasks' group stays so.
Check: `aws ec2 describe-security-groups --group-ids $TASKS_SG --query 'SecurityGroups[0].IpPermissions'` is `[]`.
What the tasks need out, for an organization that restricts egress later: the connector reaches Cloudflare on `7844` (UDP first, then TCP) and `443`; the console reaches the database on `5432`, and the bucket, the sign-in providers and SkillCDN on `443`.

## The database

Start it now; it takes five to fifteen minutes, during which the rest below is made.

```sh
aws rds create-db-subnet-group --db-subnet-group-name console --db-subnet-group-description console --subnet-ids <the subnet ids, space-separated>
node -e "process.stdout.write(require('node:crypto').randomBytes(24).toString('base64url'))" | set_secret DATABASE_PASSWORD
```

Write `scratch/db.template.json` from this template, with the size's class, and render it with the password from the secrets file (`node scratch/store-secrets.mjs render "$SECRETS" scratch/db.template.json scratch/db.json`, which fills `{{DATABASE_PASSWORD}}`):

```json
{
  "DBInstanceIdentifier": "console",
  "Engine": "postgres",
  "EngineVersion": "18",
  "DBInstanceClass": "<db.t4g.micro | db.t4g.small | db.t4g.medium>",
  "AllocatedStorage": 20,
  "MaxAllocatedStorage": <100 | 100 | 200>,
  "StorageType": "gp3",
  "StorageEncrypted": true,
  "MasterUsername": "console",
  "MasterUserPassword": "{{DATABASE_PASSWORD}}",
  "DBName": "console",
  "DBSubnetGroupName": "console",
  "VpcSecurityGroupIds": ["<db security group>"],
  "PubliclyAccessible": false,
  "MultiAZ": <false, or true for two zones>,
  "BackupRetentionPeriod": 7,
  "DeletionProtection": true,
  "AutoMinorVersionUpgrade": true,
  "CopyTagsToSnapshot": true,
  "Tags": [{ "Key": "app", "Value": "console" }]
}
```

The major version alone picks the region's current minor of PostgreSQL 18 (checked 2026-10; `aws rds describe-db-engine-versions --engine postgres --engine-version 18` lists what that is).

```sh
aws rds create-db-instance --cli-input-json file://scratch/db.json && rm scratch/db.json
# ... the bucket, the roles, the cluster and Cloudflare meanwhile ...
aws rds wait db-instance-available --db-instance-identifier console
ENDPOINT=$(aws rds describe-db-instances --db-instance-identifier console --query 'DBInstances[0].Endpoint.Address' --output text)
curl -sSf "https://truststore.pki.rds.amazonaws.com/$AWS_REGION/$AWS_REGION-bundle.pem" | set_secret DATABASE_CA
node scratch/store-secrets.mjs derive "$SECRETS" DATABASE_URL "postgres://console:{{DATABASE_PASSWORD}}@$ENDPOINT:5432/console"
```

The regional bundle holds the three authorities a database in the region may be signed by (about 4.5 KB, read 2026-10), so it covers the instance whatever authority it got; it goes in as `DATABASE_CA`, and the URL carries no `ssl` parameter of its own (the console refuses both together).
The password is base64url, so the URL needs no encoding.

## The bucket

```sh
BUCKET=console-files-$ACCOUNT
aws s3api create-bucket --bucket $BUCKET --region $AWS_REGION --create-bucket-configuration LocationConstraint=$AWS_REGION   # us-east-1: without the configuration
aws s3api put-public-access-block --bucket $BUCKET --public-access-block-configuration BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true
```

No user and no key: the tasks read and write the bucket as their own role, whose credentials the platform hands them and renews (`S3_CREDENTIALS=platform` in the task definition; `deploy/README.md` "The bucket").
The role gets the policy below when it is made.
`scratch/files-policy.json`:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    { "Effect": "Allow", "Action": ["s3:ListBucket"], "Resource": "arn:aws:s3:::<bucket>" },
    { "Effect": "Allow", "Action": ["s3:GetObject", "s3:PutObject"], "Resource": "arn:aws:s3:::<bucket>/*" },
    { "Effect": "Allow", "Action": ["s3:DeleteObject"], "Resource": "arn:aws:s3:::<bucket>/transcript/*" }
  ]
}
```

The last statement lets the console take the bytes of a sealed event off the transcript of an agent account's sessions and nothing else: no file of the board is ever deleted.
With `S3_KEY_PREFIX` set, the prefix stands before `transcript/` there.

`ListBucket` on the bucket is what the console's probe at start (`HEAD` on the bucket) needs; the objects are read and written under their hash.

## The image repository, the logs, the roles, the cluster

Two files first.
`scratch/ecs-trust.json` lets ECS tasks assume a role: `{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"ecs-tasks.amazonaws.com"},"Action":"sts:AssumeRole"}]}`.
`scratch/parameters-policy.json` lets the execution role read the console's parameters: `{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Action":["ssm:GetParameters"],"Resource":"arn:aws:ssm:<region>:<account>:parameter/console/*"}]}` (the parameters use the account's default key, which needs no `kms:Decrypt` of its own; checked 2026-10).
Then:

```sh
aws ecr create-repository --repository-name console --image-scanning-configuration scanOnPush=true --image-tag-mutability IMMUTABLE
aws logs create-log-group --log-group-name /console && aws logs put-retention-policy --log-group-name /console --retention-in-days 30
aws iam create-role --role-name console-task-execution --assume-role-policy-document file://scratch/ecs-trust.json
aws iam attach-role-policy --role-name console-task-execution --policy-arn arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy
aws iam put-role-policy --role-name console-task-execution --policy-name console-parameters --policy-document file://scratch/parameters-policy.json
aws iam create-role --role-name console-task --assume-role-policy-document file://scratch/ecs-trust.json
aws iam put-role-policy --role-name console-task --policy-name console-files --policy-document file://scratch/files-policy.json
aws iam create-service-linked-role --aws-service-name ecs.amazonaws.com    # "has been taken" means it exists: fine
aws ecs create-cluster --cluster-name console --capacity-providers FARGATE --default-capacity-provider-strategy capacityProvider=FARGATE,weight=1
```

The task role carries the files policy and nothing else: the platform hands every container of the task the role's credentials at an address it puts in the environment, and the console reads them there.

## The tunnel, the hostname and the rules at Cloudflare

1. **The tunnel.**
   `cf "/accounts/$CF_ACCOUNT/cfd_tunnel" -X POST --data '{"name":"console","config_src":"cloudflare"}' > scratch/tunnel.json`; `TUNNEL=$(jq -r .result.id scratch/tunnel.json)`; `jq -r .result.token scratch/tunnel.json | set_secret TUNNEL_TOKEN`; `rm scratch/tunnel.json`.
   Then its routing: `cf "/accounts/$CF_ACCOUNT/cfd_tunnel/$TUNNEL/configurations" -X PUT --data '{"config":{"ingress":[{"hostname":"<hostname>","service":"http://127.0.0.1:11199"},{"service":"http_status:404"}]}}'`.
   The connector runs beside the `api` container, so the service is the loopback, by its address rather than `localhost`, which may resolve to `::1` and reach the console from there; the last rule, without a hostname, is required.
2. **The hostname.**
   `cf "/zones/$ZONE/dns_records" -X POST --data '{"type":"CNAME","name":"<hostname>","content":"'$TUNNEL'.cfargotunnel.com","proxied":true,"ttl":1}'`.
   Proxied: the traffic goes through Cloudflare, which terminates TLS with its own certificate for the zone.
3. **Always HTTPS**, so that `http://` turns into `https://`, which `PUBLIC_URL` is.
   On a zone of the console's own: `cf "/zones/$ZONE/settings/always_use_https" -X PATCH --data '{"value":"on"}'`.
   On a zone that serves other hosts: the redirect rule of "A zone that serves other hosts" below, for the hostname alone.
4. **The rate limiting rule**, on the sign-in and connect paths of the console's hostname and on the path an agent account's invitation is looked up at (`/api/v1/setup/`, read without a sign-in), which is what the console asks of a proxy; the board's own traffic is not limited.
   `RULESET=$(cf "/zones/$ZONE/rulesets/phases/http_ratelimit/entrypoint" | jq -r '.result.id')`: the entry point ruleset's id, or `null` when the zone has none yet.
   With one, `cf "/zones/$ZONE/rulesets/$RULESET/rules" -X POST --data @scratch/rule.json`, which adds the rule and leaves the zone's others alone; with none, `cf "/zones/$ZONE/rulesets" -X POST --data '{"name":"console","kind":"zone","phase":"http_ratelimit","rules":[<the rule>]}'`.
   Either answer carries the ruleset with its rules: the ruleset's id and the rule's (`.result.id`, `.result.rules[-1].id`) go into the notes and the record.
   Never `PUT` on the entry point: it replaces every rule of the phase.
   `scratch/rule.json`:

```json
{
  "description": "console: sign-in, connect and setup, per client",
  "expression": "(http.host eq \"<hostname>\" and (starts_with(http.request.uri.path, \"/auth/\") or starts_with(http.request.uri.path, \"/api/v1/connect\") or starts_with(http.request.uri.path, \"/api/v1/setup/\")))",
  "action": "block",
  "enabled": true,
  "ratelimit": { "characteristics": ["ip.src", "cf.colo.id"], "period": 10, "requests_per_period": 30, "mitigation_timeout": 10 }
}
```

The Free plan allows one rate limiting rule, with a ten-second window and a ten-second block (checked 2026-10); a paid plan allows more, with longer windows.

## A zone that serves other hosts

The organization's site on the same domain is the usual case: the zone has records of its own (phase 1), and the run changes nothing zone-wide.
The hostname's record and the rate limiting rule above name the hostname, so they touch nothing of the site.
Always HTTPS is a setting of the whole zone, so for the hostname alone it is a redirect rule instead, in the phase `http_request_dynamic_redirect`,
added the same way as the rate limiting rule (`RULESET=$(cf "/zones/$ZONE/rulesets/phases/http_request_dynamic_redirect/entrypoint" | jq -r '.result.id')`, then a `POST` of the rule to it, or a new ruleset of that phase with it), with the token's "Dynamic URL Redirects: Edit" (access.md).
`scratch/redirect.json`:

```json
{
  "description": "console: https only",
  "expression": "(http.host eq \"<hostname>\" and not ssl)",
  "action": "redirect",
  "action_parameters": { "from_value": { "status_code": 301, "target_url": { "expression": "concat(\"https://\", http.host, http.request.uri.path)" }, "preserve_query_string": true } },
  "enabled": true
}
```

When the zone's `always_use_https` is `on` already (`cf "/zones/$ZONE/settings/always_use_https"`), the site has it and the console gets it with the rest: no rule is needed, and the record says so.
A rule made here goes into the notes and the record with its ruleset's id and its own, as the rate limiting rule does.
Other per-host settings of the site (its own rules, its integrity checks, its obfuscation) are the site's: the run neither reads nor changes them.

## The parameters

The generated one first, if the example of resources.md "Conventions" was not run as a step: `node -e "process.stdout.write(require('node:crypto').randomBytes(36).toString('base64url'))" | set_secret AUTH_SECRET`.
With it, the database's URL and authority and the tunnel's token in the secrets file: `node scratch/store-secrets.mjs store "$SECRETS" /console` writes each as a `SecureString` parameter `/console/<NAME>` (the certificate bundle in the advanced tier, which takes up to 8 KB; the rest standard), skipping `later` and the password that is already inside the URL.
Check: `aws ssm describe-parameters --parameter-filters Key=Name,Option=BeginsWith,Values=/console/ --query 'Parameters[].Name'`.

## The secrets the person holds

The hostname being known, the GitHub App is made by the script, with the person's one press (access.md "The GitHub App": it writes its two secrets into the secrets file and prints the client id and the app's id);
where that does not go, and for Google, one message per provider chosen with the steps of access.md "The GitHub App", by hand, and "The OAuth client", the exact URLs filled in,
the lines to add to the secrets file (`"GITHUB_CLIENT_SECRET": "<the secret>"`, and, with an organization, `"GITHUB_APP_PRIVATE_KEY": "<the key, as PEM>"`, the file's lines joined with `\n`), and `later` as the other answer.
On an answer, store it (`store` again adds what is new) and note the client id, and the app's id and the organization, for the task definition.
A provider answered `later` is left out of the task definition entirely, since the console wants both halves or neither, and so is the organization without its key, since it wants all three or none; a provider not chosen has no line in the secrets file and nothing in the record.
