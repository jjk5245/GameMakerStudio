export type RequestBody = Record<string, unknown>;

export interface HttpEvent {
  rawPath: string;
  body?: string;
  isBase64Encoded?: boolean;
  requestContext?: {
    requestId?: string;
    http?: { method?: string };
    authorizer?: { jwt?: { claims?: { sub?: string } } };
  };
}

export interface RecordKey {
  pk: string;
  sk: string;
}

export type RecordValues = Record<string, unknown>;

export interface WorkspaceRecord extends RecordKey, RecordValues {
  id: string;
  updatedAt?: string;
  status?: string;
  message?: string;
  githubRepositoryId?: number;
}

type StoreResult<Value> = Value | Promise<Value>;

// Both the DynamoDB adapter and the local in-memory store implement this contract.
export interface WorkspaceStore {
  read(key: RecordKey): StoreResult<WorkspaceRecord | undefined>;
  list(pk: string, prefix: string): StoreResult<WorkspaceRecord[]>;
  put(item: WorkspaceRecord): StoreResult<void>;
  update(key: RecordKey, values: RecordValues): StoreResult<WorkspaceRecord | undefined>;
  recentBuilds(owner: string): StoreResult<WorkspaceRecord[]>;
  queueJob(body: RequestBody, owner: string, pk: string, project: WorkspaceRecord, ticket: WorkspaceRecord): StoreResult<WorkspaceRecord>;
  download(id: string): StoreResult<string>;
}

export type CreateRepository = (name: string) => Promise<{ repository: string; githubRepositoryId: number }>;

export interface ProjectContext {
  store: WorkspaceStore;
  owner: string;
  pk: string;
  project: WorkspaceRecord;
}
