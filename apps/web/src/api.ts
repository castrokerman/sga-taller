/** Cliente de la API. Todas las llamadas pasan por aquí. */

export interface User {
  id: string;
  username: string;
  fullName: string;
  mustChangePassword: boolean;
  roles: string[];
  permissions: string[];
}

export interface AdminUser {
  id: string;
  username: string;
  fullName: string;
  email: string | null;
  active: boolean;
  locked: boolean;
  mustChangePassword: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  roles: string[];
  projects: Array<{ id: string; code: string; name: string; role: ProjectRole }>;
}

export type ProjectRole = 'RESPONSIBLE' | 'MEMBER';
export type ProjectStatus = 'ACTIVE' | 'ON_HOLD' | 'CLOSED';
export interface Person { id: string; fullName: string; active?: boolean }
export interface Project {
  id: string;
  code: string;
  name: string;
  description: string | null;
  status: ProjectStatus;
  createdAt: string;
  responsibles: Person[];
  members: Person[];
  containerCount: number;
  pendingInbound: number;
  myRole: ProjectRole | null;
}
export interface ProjectOption { id: string; code: string; name: string }
export interface ProjectInput {
  code?: string; name?: string; description?: string; status?: ProjectStatus; responsibleIds?: string[]; memberIds?: string[];
}
export interface ProjectDetail {
  project: Project;
  full: boolean;
  canEdit?: boolean;
  containers?: Array<{ id: string; code: string; description: string | null; typeName: string; locationCode: string | null; lines: number }>;
  stock?: StockLine[];
  inbound?: Array<{ id: string; code: string; status: InboundStatus; description: string | null; receivedAt: string; materialDescription: string | null; photoId: string | null }>;
  loans?: Loan[];
  movements?: MovementLine[];
}

export interface Role {
  code: string;
  name: string;
  description: string | null;
  permissions: string[];
}

export interface AuditEntry {
  id: number;
  occurredAt: string;
  action: string;
  entityType: string | null;
  entityId: string | null;
  username: string | null;
  fullName: string | null;
  before: unknown;
  after: unknown;
}

/** Módulo que el administrador técnico puede activar o desactivar. */
export interface AppModule {
  key: string;
  name: string;
  description: string;
  enabled: boolean;
  roleHolders: string[];
  open: number;
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/** Clave única por operación: si el móvil reenvía la petición, el servidor no la repite. */
export function newOperationKey(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
}

async function send(method: string, path: string, body?: unknown, key?: string): Promise<Response> {
  try {
    return await fetch(path, {
      method,
      credentials: 'same-origin',
      headers: {
        'x-sga-client': 'web',
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(key ? { 'idempotency-key': key } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'SIN_CONEXION', 'No hay conexión con el servidor. Comprueba la red y vuelve a intentarlo');
  }
}

async function failure(res: Response): Promise<ApiError> {
  const data = await res.json().catch(() => null);
  return new ApiError(res.status, data?.error?.code ?? 'ERROR', data?.error?.message ?? 'Ha ocurrido un error inesperado');
}

async function request<T>(method: string, path: string, body?: unknown, key?: string): Promise<T> {
  const res = await send(method, path, body, key);
  if (!res.ok) throw await failure(res);
  return (await res.json()) as T;
}

// ---- Almacén ---------------------------------------------------------------

export interface LocationSummary {
  id: string;
  code: string;
  /** Parte propia del código; el resto lo pone la ubicación superior. */
  segment: string;
  /** Número propio (EST03 → 3); null en las zonas y en las antiguas sin recodificar. */
  seq: number | null;
  typePrefix: string;
  parentCode: string | null;
  /** Foto principal, si tiene. */
  photoId: string | null;
  name: string;
  description: string | null;
  parentId: string | null;
  qrToken: string;
  typeCode: string;
  typeName: string;
  /** Su tipo guarda contenido directamente (armario, cajonera…); si no, solo aloja contenedores. */
  holdsContent: boolean;
  /** Plantilla de la vista frontal de su tipo (rama labo-organizador). */
  frontView: FrontViewKind | null;
  /** Tipos de contenedor que admite (vacío: cualquiera). */
  allowedContainerTypes: string[];
  /** Líneas de contenido suelto directamente en ella. */
  looseLines: number;
  maxCapacity: number | null;
  allowedHazardClasses: string[];
  active: boolean;
  childCount: number;
  containerCount: number;
  createdAt: string;
}

export interface ContainerSummary {
  id: string;
  code: string;
  qrToken: string;
  status: 'ACTIVE' | 'RETIRED' | 'OUT';
  reusePolicy: 'REUSABLE' | 'DISPOSABLE';
  description: string | null;
  locationId: string | null;
  parentContainerId: string | null;
  responsibleUserId: string | null;
  responsibleName: string | null;
  typeCode: string;
  typeName: string;
  createdAt: string;
  retiredAt: string | null;
  childCount: number;
  photoId: string | null;
  /** Proyecto del contenedor: lo que hay dentro está reservado para él. */
  projectId: string | null;
  projectCode: string | null;
  projectName: string | null;
  /** Responsables del proyecto, separados por comas. */
  projectResponsibles: string | null;
  /** La foto más reciente de lo que lleva dentro, y cuándo se hizo. */
  contentsPhotoId: string | null;
  contentsPhotoAt: string | null;
  /** Las últimas fotos del contenido, la más reciente primero. */
  contentsPhotoIds: string[];
  /** Qué lleva dentro, en texto libre. */
  contentDescription: string | null;
}

export interface PathItem {
  id: string;
  code: string;
  name?: string;
}

export interface LocationDetail {
  location: LocationSummary;
  path: PathItem[];
  children: LocationSummary[];
  containers: ContainerSummary[];
}

export interface ContainerMovement {
  movementNumber: number;
  movementType: string;
  performedAt: string;
  performedBy: string;
  reason: string | null;
  fromLocation: string | null;
  fromContainer: string | null;
  toLocation: string | null;
  toContainer: string | null;
}

export interface ContainerContent {
  stockBalanceId: string;
  internalRef: string;
  description: string;
  unitCode: string;
  quantityTracking: string;
  lotCode: string | null;
  quantity: number | null;
}

export interface ContainerDetail {
  container: ContainerSummary;
  containerPath: PathItem[];
  locationPath: PathItem[];
  children: ContainerSummary[];
  content: ContainerContent[];
  movements: ContainerMovement[];
}

export interface MoveResult extends ContainerDetail {
  movementNumber: number;
  descendantsMoved: number;
  destination: string;
}

/** El árbol trae los mismos datos que las listas, para poder editarlo en tabla. */
export type TreeLocation = LocationSummary;
export type TreeContainer = ContainerSummary;


// ---- Inventario ------------------------------------------------------------

export type Tracking = 'EXACT' | 'ESTIMATED' | 'NOT_TRACKED';

export interface Unit { code: string; name: string; decimals: number }

export interface Family {
  id: string;
  code: string;
  name: string;
  parentId: string | null;
  defaultUnitCode: string | null;
  active: boolean;
  path: string;
  ancestorIds: string[];
  materialCount: number;
  childCount: number;
  /** Tipo de contenido del que cuelga (las subfamilias, el de su familia). */
  contentTypeCode: string;
}

export interface Material {
  id: string;
  internalRef: string;
  description: string;
  familyId: string;
  familyName: string;
  manufacturer: string | null;
  manufacturerRef: string | null;
  materialSpec: string | null;
  qualityGrade: string | null;
  dimensions: string | null;
  unitCode: string;
  decimals: number;
  quantityTracking: Tracking;
  lotTracked: boolean;
  isLoanable: boolean;
  minStock: number | null;
  notes: string | null;
  status: 'ACTIVE' | 'OBSOLETE';
  /** Si se eliminó con historial: ya no sale en listas. */
  deletedAt?: string | null;
  createdAt: string;
  quantity: number | null;
  quantityFree: number;
  places: number;
  needsRecount: boolean;
  lowStock: boolean;
  onLoan: number;
  /** El préstamo abierto (el que vence antes): a quién, para qué proyecto y si se ha pasado. */
  openLoan?: { borrowerName: string; projectCode: string | null; projectName: string | null; dueAt: string; overdue: boolean } | null;
  photoId: string | null;
  /** Tipo de contenido: Material, Herramienta, Equipo, Consumible… */
  contentTypeCode: string;
  contentTypeName: string;
  /** Su tipo se lleva por unidad: es una sola unidad física, con su código y su QR. */
  unitTracked: boolean;
  serialNumber: string | null;
  qrToken: string;
}

export type MaterialInput = Partial<Omit<Material,
  'id' | 'familyName' | 'decimals' | 'createdAt' | 'quantity' | 'quantityFree' | 'places' | 'needsRecount' | 'lowStock' | 'onLoan' | 'openLoan' | 'contentTypeName' | 'unitTracked' | 'qrToken'>>;

export interface ContentType {
  code: string;
  name: string;
  codePrefix: string;
  defaultTracking: Tracking;
  defaultLoanable: boolean;
  unitTracked: boolean;
  active: boolean;
  sortOrder: number;
  contentCount: number;
}

export interface Allocation { availability: 'FREE' | 'RESTRICTED'; quantity: number; projectCode: string | null; projectName: string | null }

export interface StockLine {
  id: string;
  materialId: string;
  /** Primera foto del contenido, si tiene. */
  photoId: string | null;
  /** Unidad con su propio código (herramienta, equipo): no se recuenta. */
  unitTracked: boolean;
  internalRef: string;
  description: string;
  unitCode: string;
  decimals: number;
  quantityTracking: Tracking;
  isLoanable: boolean;
  lotId: string | null;
  lotCode: string | null;
  containerId: string | null;
  locationId: string | null;
  placeCode: string;
  locationCode: string | null;
  quantity: number | null;
  quantityFree: number | null;
  quantityRestricted: number;
  quantityProjectFree: number;
  needsRecount: boolean;
  lastCountedAt: string | null;
  updatedAt: string;
  allocations: Allocation[];
}

export interface MovementLine {
  movementId: string;
  /** Foto del albarán o pedido de la entrada. */
  documentPhotoId: string | null;
  movementNumber: number;
  movementType: string;
  performedAt: string;
  performedBy: string;
  reason: string | null;
  externalReference: string | null;
  reversesNumber: number | null;
  reversedByNumber: number | null;
  lineNo: number;
  materialId: string;
  internalRef: string;
  description: string;
  unitCode: string;
  quantityTracking: Tracking;
  quantityDelta: number | null;
  quantityAfter: number | null;
  lotCode: string | null;
  containerId: string | null;
  locationId: string | null;
  placeCode: string;
}

export interface Loan {
  id: string;
  projectId: string | null;
  projectCode: string | null;
  projectName: string | null;
  materialId: string;
  internalRef: string;
  description: string;
  unitCode: string;
  quantity: number;
  borrowerId: string;
  borrowerName: string;
  loanedAt: string;
  dueAt: string;
  returnedAt: string | null;
  status: 'OPEN' | 'RETURNED' | 'LOST';
  notes: string | null;
  overdue: boolean;
  fromCode: string | null;
  containerId: string | null;
  locationId: string | null;
  lotCode: string | null;
}

export interface MaterialDetail {
  material: Material;
  familyPath: string;
  stock: StockLine[];
  movements: MovementLine[];
  loans: Loan[];
}

export interface OpResult {
  movementNumber: number;
  message: string;
  remaining: number | null;
  needsRecount?: boolean;
  emptyDisposable?: string | null;
  /** Herramientas y equipos: las unidades que han entrado, cada una con su código. */
  units?: UnitRef[];
  /** El movimiento (para unirle la foto del albarán). */
  movementId?: string;
  /** Contenedores cuyo contenido ha cambiado con esta operación. */
  containers?: Array<{ id: string; code: string }>;
}
export interface UnitRef { id: string; internalRef: string }

export interface PlaceRef { containerId?: string; locationId?: string }


// ---- Fotos, anotaciones y avisos -----------------------------------------------

export type EntityType = 'location' | 'container' | 'material' | 'movement';

export interface Photo {
  id: string;
  position: number;
  width: number;
  height: number;
  caption: string | null;
  mimeType: string;
  bytes: number;
  uploadedAt: string;
  uploadedById: string;
  uploadedBy: string;
  /** GENERAL: foto de la cosa en sí. CONTENTS: lo que lleva dentro un contenedor. */
  purpose: PhotoPurpose;
}
export type PhotoPurpose = 'GENERAL' | 'CONTENTS';

export interface Note {
  id: string;
  body: string;
  notify: boolean;
  createdAt: string;
  createdById: string;
  createdBy: string;
  recipients: string[];
  /** Si es una respuesta, el comentario al que responde. */
  parentId: string | null;
}

export interface AppNotification {
  id: string;
  createdAt: string;
  readAt: string | null;
  /** De un comentario o de una recepción pendiente de identificar. */
  kind: 'note' | 'inbound' | 'departure' | 'purchase' | 'authorization';
  noteId: string | null;
  /** El comentario es una respuesta a otro. */
  isReply?: boolean;
  body: string;
  entityType: EntityType | 'inbound' | 'departure' | 'purchase' | 'authorization';
  inboundStatus: InboundStatus | null;
  /** Una recepción que me toca identificar y sigue pendiente. */
  actionNeeded: boolean | null;
  entityId: string;
  entityCode: string | null;
  entityName: string | null;
  createdBy: string;
}

export type InboundStatus = 'PENDING' | 'DONE' | 'CANCELLED';
export type Disposition = 'STORE' | 'DEPLOY';
export interface PhotoData { image: string; thumbnail: string; width: number; height: number }

/** Algo recibido que identifica su responsable. */
export interface Inbound {
  id: string;
  number: number;
  code: string;
  status: InboundStatus;
  description: string | null;
  packages: number | null;
  externalReference: string | null;
  receivedAt: string;
  receivedById: string;
  receivedBy: string;
  responsibleId: string;
  responsible: string;
  containerId: string | null;
  locationId: string | null;
  placeCode: string;
  photoId: string | null;
  photoCount: number;
  materialId: string | null;
  materialRef: string | null;
  materialDescription: string | null;
  unitCode: string | null;
  quantity: number | null;
  lotCode: string | null;
  projectRef: string | null;
  projectId: string | null;
  preReceiptId: string | null;
  /** Lo anunciado en la pre-recepción enlazada: código, descripción, proveedor y pedido. */
  preReceipt: string | null;
  usagePlace: string | null;
  disposition: Disposition | null;
  finalContainerId: string | null;
  finalLocationId: string | null;
  finalPlaceCode: string | null;
  completionNote: string | null;
  completedAt: string | null;
  completedBy: string | null;
  cancelReason: string | null;
  cancelledAt: string | null;
  cancelledBy: string | null;
}

export type PreReceiptStatus = 'OPEN' | 'RECEIVED' | 'CANCELLED';
/** Lo que alguien espera que llegue. */
export interface PreReceipt {
  id: string;
  number: number;
  code: string;
  status: PreReceiptStatus;
  description: string;
  supplier: string | null;
  orderRef: string | null;
  projectId: string | null;
  projectLabel: string | null;
  expectedDate: string | null;
  note: string | null;
  createdById: string;
  createdBy: string;
  createdAt: string;
  inboundId: string | null;
  inboundCode: string | null;
  receivedAt: string | null;
  cancelledAt: string | null;
  late: boolean;
  /** En las sugerencias: cuántas palabras de lo escrito coinciden. */
  score?: number;
}

export interface InboundCompletion {
  materialId?: string;
  newMaterial?: { contentTypeCode?: string; description: string; familyId: string; unitCode: string; manufacturer?: string; manufacturerRef?: string };
  quantity?: number;
  lotCode?: string;
  projectRef?: string;
  projectId?: string | null;
  usagePlace?: string;
  disposition: Disposition;
  containerId?: string;
  locationId?: string;
  usePhotoForMaterial: boolean;
  note?: string;
}

export interface SearchResult {
  materials: Array<{
    id: string; internalRef: string; description: string; unitCode: string; quantityTracking: Tracking; status: string;
    familyName: string; photoId: string | null;
    places: Array<{ containerId: string | null; locationId: string | null; placeCode: string; locationCode: string | null; quantity: number | null }>;
  }>;
  containers: Array<{
    id: string; code: string; description: string | null; contentDescription: string | null; typeName: string; status: string; locationCode: string | null;
    locationId: string | null; parentCode: string | null; parentContainerId: string | null; photoId: string | null;
  }>;
  locations: Array<{ id: string; code: string; name: string; typeName: string; active: boolean; parentCode: string | null; photoId: string | null }>;
}

export const photoUrl = (id: string, size: 'thumb' | 'image' = 'thumb') => `/api/photos/${id}/${size}`;

export interface LocationType {
  code: string; name: string; active: boolean; codePrefix: string; sortOrder: number; locationCount: number;
  holdsContent: boolean; allowedContainerTypes: string[];
  /** Dentro de otra, solo el número: ALM-EST01-01. */
  numberOnly: boolean;
  /** Lo que va delante del número en el código ('' si es «solo número»). */
  segmentPrefix: string;
  /** Sububicaciones que se crean al dar de alta una de este tipo, y cuántas por defecto. */
  childTypeCode: string | null;
  defaultChildren: number;
}
/** Cómo se ve la parte propia de un tipo: «EST01» o «01». */
export const segmentExample = (t: { segmentPrefix: string }) => `${t.segmentPrefix}01`;
export interface ContainerType { code: string; name: string; codePrefix: string; defaultReusePolicy: string; active: boolean; containerCount: number }
export interface ScanHit { kind: 'container' | 'location' | 'equipment' | 'material'; id: string; code: string; name: string | null }
export type LabelFormat = '4x6' | 'a4-24';
export interface LabelRef { kind: 'location' | 'container' | 'material'; id: string }

// ---- Vista frontal (rama labo-organizador) --------------------------------------
export type FrontViewKind = 'RACK' | 'CABINET' | 'DRAWERS' | 'SHELF';
export interface FrontLocation {
  id: string;
  code: string;
  name: string;
  typeCode: string;
  typeName: string;
  frontView: FrontViewKind | null;
  holdsContent: boolean;
  widthCm: number | null;
  heightCm: number | null;
  depthCm: number | null;
  frameX: number | null;
  frameY: number | null;
  uprights: number[];
  parentId: string | null;
  looseLines: number;
  childCount: number;
  containerCount: number;
}
export interface FrontContainer {
  id: string;
  code: string;
  locationId: string;
  typeCode: string;
  typeName: string;
  widthCm: number | null;
  heightCm: number | null;
  ownSize: boolean;
  frameX: number | null;
  frameY: number | null;
  description: string | null;
  contentDescription: string | null;
  projectId: string | null;
  projectCode: string | null;
  projectName: string | null;
  responsibleName: string | null;
  childCount: number;
  contentLines: number;
}
export interface FrontViewData {
  location: FrontLocation;
  path: PathItem[];
  children: FrontLocation[];
  grandchildren: FrontLocation[];
  containers: FrontContainer[];
  canEdit: boolean;
}
export interface GeoInput { id: string; frameX?: number | null; frameY?: number | null; widthCm?: number | null; heightCm?: number | null }
export interface FrontViewInput {
  widthCm?: number | null; heightCm?: number | null; depthCm?: number | null; uprights?: number[];
  children?: GeoInput[]; containers?: GeoInput[];
}
export interface FrontViewTypes {
  locationTypes: Array<{ code: string; name: string; frontView: FrontViewKind | null }>;
  containerTypes: Array<{ code: string; name: string; widthCm: number | null; heightCm: number | null }>;
}

// ---- Solicitudes de compra (Fase 4) -----------------------------------------
export type PurchaseStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'ORDERED' | 'RECEIVED' | 'CANCELLED';
export type PurchaseArea = 'TALLER' | 'LABORATORIO' | 'OTRO';
export interface Purchase {
  id: string;
  code: string;
  status: PurchaseStatus;
  area: PurchaseArea;
  materialId: string | null;
  materialRef: string | null;
  description: string;
  quantity: number;
  unit: string;
  projectId: string | null;
  projectCode: string | null;
  projectName: string | null;
  neededBy: string | null;
  suggestedSupplier: string | null;
  reference: string | null;
  estimatedPrice: number | null;
  reason: string | null;
  requestedById: string;
  requestedBy: string;
  createdAt: string;
  decidedBy: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  orderedBy: string | null;
  orderedAt: string | null;
  supplier: string | null;
  orderRef: string | null;
  expectedDate: string | null;
  preReceiptId: string | null;
  preReceiptCode: string | null;
  inboundId: string | null;
  receivedAt: string | null;
  cancelledBy: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  late: boolean;
}
export interface PurchaseInput {
  area: PurchaseArea; materialId?: string | null; description: string; quantity: number; unit?: string; projectId?: string | null;
  neededBy?: string | null; suggestedSupplier?: string; reference?: string; estimatedPrice?: number | null; reason?: string;
}

// ---- Autorizaciones para usar lo reservado (Fase 4) --------------------------
export type AuthorizationStatus = 'PENDING' | 'APPROVED' | 'PARTIALLY_APPROVED' | 'REJECTED' | 'FULFILLED' | 'CANCELLED' | 'EXPIRED';
export interface Authorization {
  id: string;
  code: string;
  status: AuthorizationStatus;
  materialId: string;
  internalRef: string;
  description: string;
  unitCode: string;
  quantityTracking: Tracking;
  lotCode: string | null;
  containerId: string | null;
  locationId: string | null;
  placeCode: string;
  projectId: string | null;
  projectCode: string | null;
  projectName: string | null;
  responsibleUserId: string | null;
  responsibleName: string | null;
  byContainer: boolean;
  quantityRequested: number;
  quantityAuthorized: number | null;
  quantityUsed: number;
  reason: string;
  requesterId: string;
  requester: string;
  createdAt: string;
  decidedAt: string | null;
  decidedBy: string | null;
  decisionComment: string | null;
  expiresAt: string | null;
  closedAt: string | null;
  cancelledBy: string | null;
}

export const api = {
  frontView: (id: string) => request<FrontViewData>('GET', `/api/locations/${id}/front-view`),
  saveFrontView: (id: string, data: FrontViewInput) => request<FrontViewData>('PUT', `/api/locations/${id}/front-view`, data),
  frontViewTypes: () => request<FrontViewTypes>('GET', '/api/front-view/types'),
  setFrontViewKind: (code: string, frontView: FrontViewKind | null) =>
    request<{ type: { code: string; frontView: FrontViewKind | null } }>('PUT', `/api/location-types/${code}/front-view`, { frontView }),
  setContainerTypeSize: (code: string, widthCm: number | null, heightCm: number | null) =>
    request<{ type: { code: string } }>('PUT', `/api/container-types/${code}/size`, { widthCm, heightCm }),
  authorizations: (scope: 'mine' | 'todo' | 'all') =>
    request<{ items: Authorization[]; toDecide: number; canSeeAll: boolean }>('GET', `/api/authorizations?scope=${scope}`),
  authorizationsCount: () => request<{ toDecide: number; mineReady: number }>('GET', '/api/authorizations/count'),
  authorization: (id: string) => request<{ item: Authorization; canDecide: boolean; canCancel: boolean }>('GET', `/api/authorizations/${id}`),
  requestAuthorization: (data: { balanceId: string; quantity?: number; reason: string }) =>
    request<{ id: string; code: string; warning: string | null }>('POST', '/api/authorizations', data),
  decideAuthorization: (id: string, data: { approve: boolean; quantity?: number; comment?: string }) =>
    request<{ item: Authorization }>('POST', `/api/authorizations/${id}/decide`, data),
  cancelAuthorization: (id: string) => request<{ item: Authorization }>('POST', `/api/authorizations/${id}/cancel`),
  purchases: (scope: 'mine' | 'all' = 'mine') =>
    request<{ items: Purchase[]; canSeeAll: boolean; canManage: boolean; canRequest: boolean }>('GET', `/api/purchases?scope=${scope}`),
  purchasesCount: () => request<{ toProcess: number | null; mineOpen: number }>('GET', '/api/purchases/count'),
  purchase: (id: string) => request<{ item: Purchase; canManage: boolean; canCancel: boolean }>('GET', `/api/purchases/${id}`),
  createPurchase: (data: PurchaseInput) => request<{ item: Purchase }>('POST', '/api/purchases', data),
  decidePurchase: (id: string, approve: boolean, note?: string) =>
    request<{ item: Purchase }>('POST', `/api/purchases/${id}/decide`, { approve, ...(note ? { note } : {}) }),
  orderPurchase: (id: string, data: { supplier: string; orderRef?: string; expectedDate?: string | null; note?: string }) =>
    request<{ item: Purchase }>('POST', `/api/purchases/${id}/order`, data),
  cancelPurchase: (id: string, reason?: string) => request<{ item: Purchase }>('POST', `/api/purchases/${id}/cancel`, reason ? { reason } : {}),
  me: () => request<{ user: User }>('GET', '/api/auth/me'),
  login: (username: string, password: string) =>
    request<{ user: User }>('POST', '/api/auth/login', { username, password }),
  logout: () => request<{ ok: true }>('POST', '/api/auth/logout'),
  changePassword: (currentPassword: string, newPassword: string) =>
    request<{ ok: true }>('POST', '/api/auth/change-password', { currentPassword, newPassword }),

  roles: () => request<{ roles: Role[]; disabledRoles?: string[] }>('GET', '/api/admin/roles'),
  modules: () => request<{ modules: AppModule[] }>('GET', '/api/admin/modules'),
  setModule: (key: string, enabled: boolean) => request<{ key: string; enabled: boolean }>('PUT', `/api/admin/modules/${key}`, { enabled }),
  users: () => request<{ users: AdminUser[] }>('GET', '/api/admin/users'),
  createUser: (data: { username: string; fullName: string; password: string; roles: string[] }) =>
    request<{ user: AdminUser }>('POST', '/api/admin/users', data),
  deleteUser: (id: string) => request<{ ok: true; fullName: string }>('DELETE', `/api/admin/users/${id}`),
  updateUser: (id: string, data: { fullName?: string; active?: boolean; roles?: string[] }) =>
    request<{ user: AdminUser }>('PATCH', `/api/admin/users/${id}`, data),
  resetPassword: (id: string, newPassword: string) =>
    request<{ ok: true }>('POST', `/api/admin/users/${id}/reset-password`, { newPassword }),
  audit: (f: { limit?: number; before?: number; action?: string; userId?: string; from?: string; to?: string; q?: string }) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(f)) if (v !== undefined && v !== '') qs.set(k, String(v));
    return request<{ entries: AuditEntry[]; more: boolean }>('GET', `/api/admin/audit?${qs}`);
  },
  auditActions: () =>
    request<{ actions: Array<{ action: string; n: number }>; users: Array<{ id: string; fullName: string }> }>('GET', '/api/admin/audit/actions'),

  locationTypes: () => request<{ types: LocationType[] }>('GET', '/api/location-types'),
  createLocationType: (data: { name: string; codePrefix: string; holdsContent?: boolean; allowedContainerTypes?: string[] }) =>
    request<{ type: LocationType }>('POST', '/api/location-types', data),
  updateLocationType: (code: string, data: { name?: string; codePrefix?: string; active?: boolean; holdsContent?: boolean; allowedContainerTypes?: string[]; numberOnly?: boolean; childTypeCode?: string | null; defaultChildren?: number }) =>
    request<{ recoded: number }>('PATCH', `/api/location-types/${code}`, data),
  updateContainerType: (code: string, data: { name?: string; codePrefix?: string; defaultReusePolicy?: string; active?: boolean }) =>
    request<{ recoded: number }>('PATCH', `/api/container-types/${code}`, data),
  nextLocationCode: (parentId: string, typeCode: string, exceptId?: string) =>
    request<{ parentCode: string | null; typePrefix: string; seq: number; code: string }>(
      'GET', `/api/locations/next-code?parentId=${parentId}&typeCode=${typeCode}${exceptId ? `&exceptId=${exceptId}` : ''}`,
    ),
  contentTypes: () => request<{ types: ContentType[] }>('GET', '/api/content-types'),
  createContentType: (data: { name: string; codePrefix: string; defaultTracking?: Tracking; defaultLoanable?: boolean; unitTracked?: boolean }) =>
    request<{ code: string }>('POST', '/api/content-types', data),
  updateContentType: (code: string, data: { name?: string; codePrefix?: string; defaultTracking?: Tracking; defaultLoanable?: boolean; unitTracked?: boolean; active?: boolean }) =>
    request<{ recoded: number }>('PATCH', `/api/content-types/${code}`, data),
  containerTypes: () => request<{ types: ContainerType[] }>('GET', '/api/container-types'),
  createContainerType: (data: { code?: string; name: string; codePrefix: string; defaultReusePolicy: string }) =>
    request<{ type: ContainerType }>('POST', '/api/container-types', data),

  boxLoose: (id: string, typeCode = 'CAJA') => request<{ containerId: string; code: string; lines: number }>('POST', `/api/locations/${id}/box-loose`, { typeCode }),
  deleteMaterial: (id: string) => request<{ ok: true; ref: string; keptHistory: boolean; withdrawn: number }>('DELETE', `/api/materials/${id}`),
  deleteContainer: (id: string) => request<{ ok: true; code: string; keptHistory: boolean; withdrawn: number }>('DELETE', `/api/containers/${id}`),
  deleteLocation: (id: string) => request<{ ok: true; code: string }>('DELETE', `/api/locations/${id}`),
  rootLocations: () => request<{ locations: LocationSummary[] }>('GET', '/api/locations'),
  location: (id: string) => request<LocationDetail>('GET', `/api/locations/${id}`),
  createLocation: (data: { segment?: string; seq?: number; name: string; typeCode: string; parentId?: string; maxCapacity?: number; children?: number }) =>
    request<{ location: LocationSummary & { childCodes: string[] } }>('POST', '/api/locations', data),
  updateLocation: (id: string, data: { segment?: string; seq?: number; typeCode?: string; name?: string; maxCapacity?: number | null; active?: boolean }) =>
    request<{ location: LocationSummary; descendantsRecoded: number }>('PATCH', `/api/locations/${id}`, data),
  bulkLocations: (items: Array<{ id: string } & Record<string, unknown>>) =>
    request<{ locations: LocationSummary[]; descendantsRecoded: number }>('PATCH', '/api/locations/bulk', { items }),
  recodePreview: () =>
    request<{ changes: Array<{ id: string; code: string; newCode: string; conflictWith: string | null }> }>('GET', '/api/locations/recode-preview'),
  recode: (key: string) => request<{ recoded: number }>('POST', '/api/locations/recode', undefined, key),

  searchContainers: (q: string) =>
    request<{ containers: ContainerSummary[] }>('GET', `/api/containers?q=${encodeURIComponent(q)}`),
  container: (id: string) => request<ContainerDetail>('GET', `/api/containers/${id}`),
  createContainers: (
    data: { typeCode: string; locationId?: string; parentContainerId?: string; quantity: number; description?: string; contentDescription?: string; force?: boolean },
    key: string,
  ) => request<{ containers: ContainerSummary[] }>('POST', '/api/containers', data, key),
  bulkContainers: (items: Array<{ id: string } & Record<string, unknown>>) =>
    request<{ containers: ContainerSummary[] }>('PATCH', '/api/containers/bulk', { items }),
  updateContainer: (id: string, data: { description?: string; contentDescription?: string; reusePolicy?: string; responsibleUserId?: string | null }) =>
    request<ContainerDetail>('PATCH', `/api/containers/${id}`, data),
  moveContainer: (id: string, data: { toLocationId?: string; toParentContainerId?: string; force?: boolean }, key: string) =>
    request<MoveResult>('POST', `/api/containers/${id}/move`, data, key),
  retireContainer: (id: string, reason: string, key: string) =>
    request<ContainerDetail>('POST', `/api/containers/${id}/retire`, { reason }, key),
  retireContainerWith: (
    id: string,
    data: {
      reason?: string;
      items: Array<{ balanceId: string; action: 'TRASH' | 'MOVE' | 'EXTERNAL'; toContainerId?: string; toLocationId?: string; destination?: string }>;
      children: Array<{ containerId: string; toContainerId?: string; toLocationId?: string }>;
    },
    key: string,
  ) => request<ContainerDetail>('POST', `/api/containers/${id}/retire`, data, key),

  locationDuplicateProposal: (id: string) =>
    request<{ code: string; prefix: string | null; segment: string; typePrefix: string | null; seq: number | null; name: string; descendantCount: number; childrenCopyable: boolean; blockingChildCode: string | null }>(
      'GET', `/api/locations/${id}/duplicate-proposal`,
    ),
  duplicateLocation: (id: string, data: { segment?: string; seq?: number; name: string; includeChildren: boolean }, key: string) =>
    request<{ location: LocationSummary; created: number }>('POST', `/api/locations/${id}/duplicate`, data, key),
  duplicateContainer: (id: string, data: { quantity: number; includeChildren: boolean; force?: boolean }, key: string) =>
    request<{ containers: ContainerSummary[] }>('POST', `/api/containers/${id}/duplicate`, data, key),


  units: () => request<{ units: Unit[] }>('GET', '/api/units'),
  families: () => request<{ families: Family[] }>('GET', '/api/material-families'),
  createFamily: (data: { name: string; parentId?: string; defaultUnitCode?: string; contentTypeCode?: string }) =>
    request<{ family: Family }>('POST', '/api/material-families', data, newOperationKey()),
  updateFamily: (id: string, data: { name?: string; parentId?: string | null; defaultUnitCode?: string | null; active?: boolean; contentTypeCode?: string }) =>
    request<{ family: Family }>('PATCH', `/api/material-families/${id}`, data),
  deleteFamily: (id: string) => request<{ ok: true }>('DELETE', `/api/material-families/${id}`),

  materials: (includeObsolete = false) =>
    request<{ materials: Material[] }>('GET', `/api/materials?includeObsolete=${includeObsolete}`),
  material: (id: string) => request<MaterialDetail>('GET', `/api/materials/${id}`),
  createMaterial: (data: MaterialInput) => request<{ material: Material }>('POST', '/api/materials', data, newOperationKey()),
  updateMaterial: (id: string, data: MaterialInput) => request<{ material: Material }>('PATCH', `/api/materials/${id}`, data),
  bulkMaterials: (items: Array<{ id: string } & MaterialInput>) =>
    request<{ materials: Material[] }>('PATCH', '/api/materials/bulk', { items }),

  stockAt: (place: PlaceRef) =>
    request<{ stock: StockLine[] }>('GET', `/api/stock?${place.containerId ? `containerId=${place.containerId}` : `locationId=${place.locationId}`}`),
  movements: (limit = 300) => request<{ movements: MovementLine[] }>('GET', `/api/stock/movements?limit=${limit}`),
  receive: (data: PlaceRef & { materialId: string; quantity?: number; lotCode?: string; reason?: string; externalReference?: string; isReturn?: boolean; projectId?: string; responsibleUserId?: string }, key: string) =>
    request<OpResult>('POST', '/api/stock/receipt', data, key),
  withdraw: (data: { balanceId: string; quantity?: number; reason?: string; exhausted?: boolean }, key: string) =>
    request<OpResult>('POST', '/api/stock/withdraw', data, key),
  transfer: (data: { balanceId: string; quantity?: number; toContainerId?: string; toLocationId?: string; reason?: string }, key: string) =>
    request<OpResult>('POST', '/api/stock/transfer', data, key),
  count: (data: { balanceId: string; counted?: number; present?: boolean; reason?: string }, key: string) =>
    request<OpResult>('POST', '/api/stock/count', data, key),
  reverse: (movementId: string, reason: string, key: string) =>
    request<OpResult>('POST', `/api/stock/movements/${movementId}/reverse`, { reason }, key),
  loans: (all = false) => request<{ loans: Loan[]; everyone: boolean }>('GET', `/api/loans?all=${all}`),
  lend: (data: { balanceId: string; quantity?: number; dueDate?: string; borrowerId?: string; notes?: string; projectId?: string }, key: string) =>
    request<OpResult>('POST', '/api/loans', data, key),
  returnLoan: (id: string, data: PlaceRef & { notes?: string }, key: string) =>
    request<OpResult>('POST', `/api/loans/${id}/return`, data, key),


  photos: (entityType: EntityType | 'inbound', entityId: string) =>
    request<{ photos: Photo[] }>('GET', `/api/photos?entityType=${entityType}&entityId=${entityId}`),
  addPhoto: (data: { entityType: EntityType; entityId: string; image: string; thumbnail: string; width: number; height: number; purpose?: PhotoPurpose }, key: string) =>
    request<{ photo: Photo }>('POST', '/api/photos', data, key),
  makePrimaryPhoto: (id: string) => request<{ ok: true }>('POST', `/api/photos/${id}/primary`, {}),
  deletePhoto: (id: string) => request<{ ok: true }>('DELETE', `/api/photos/${id}`),
  notes: (entityType: EntityType, entityId: string) =>
    request<{ notes: Note[] }>('GET', `/api/notes?entityType=${entityType}&entityId=${entityId}`),
  noteRecipients: (entityType: EntityType, entityId: string) =>
    request<{ suggested: string[]; users: Array<{ id: string; fullName: string; roles: string[] }> }>(
      'GET', `/api/notes/recipients?entityType=${entityType}&entityId=${entityId}`,
    ),
  addNote: (data: { entityType: EntityType; entityId: string; body: string; notify: boolean; recipientIds?: string[]; parentId?: string }, key: string) =>
    request<{ note: Note; notified: number }>('POST', '/api/notes', data, key),
  notifications: (all = false) => request<{ notifications: AppNotification[] }>('GET', `/api/notifications?all=${all}`),
  unreadCount: () => request<{ unread: number }>('GET', '/api/notifications/count'),
  markRead: (id: string) => request<{ ok: true }>('POST', `/api/notifications/${id}/read`, {}),
  markAllRead: () => request<{ marked: number }>('POST', '/api/notifications/read-all', {}),

  inbound: (status: InboundStatus | 'ALL' = 'PENDING', scope: 'mine' | 'all' = 'mine') =>
    request<{ items: Inbound[] }>('GET', `/api/inbound?status=${status}&scope=${scope}`),
  inboundCount: () => request<{ mine: number; received: number; total: number | null }>('GET', '/api/inbound/count'),
  inboundItem: (id: string) => request<{ item: Inbound; canComplete: boolean; canCancel: boolean }>('GET', `/api/inbound/${id}`),
  inboundProjects: () => request<{ projects: string[] }>('GET', '/api/inbound/projects'),
  createInbound: (
    data: { responsibleUserId?: string; projectId?: string; preReceiptId?: string; containerId?: string; locationId?: string; description?: string; packages?: number; externalReference?: string; photos: PhotoData[] },
    key: string,
  ) => request<{ id: string; code: string; responsible: string; notified: boolean; placeCode: string }>('POST', '/api/inbound', data, key),
  completeInbound: (id: string, data: InboundCompletion, key: string) =>
    request<{ message: string; materialId: string; finalPlaceCode: string | null; units?: UnitRef[] }>('POST', `/api/inbound/${id}/complete`, data, key),
  splitUnits: (id: string) => request<{ units: UnitRef[] }>('POST', `/api/materials/${id}/split-units`),
  reassignInbound: (id: string, data: { responsibleUserId: string; note?: string }, key: string) =>
    request<{ ok: true; responsible: string }>('POST', `/api/inbound/${id}/reassign`, data, key),
  cancelInbound: (id: string, reason: string, key: string) =>
    request<{ ok: true }>('POST', `/api/inbound/${id}/cancel`, { reason }, key),

  projects: (closed = false) => request<{ projects: Project[]; canManage: boolean }>('GET', `/api/projects?closed=${closed}`),
  projectOptions: () => request<{ projects: ProjectOption[] }>('GET', '/api/projects/options'),
  project: (id: string) => request<ProjectDetail>('GET', `/api/projects/${id}`),
  createProject: (data: ProjectInput & { code: string; name: string; responsibleIds: string[] }) =>
    request<{ id: string; code: string }>('POST', '/api/projects', data),
  updateProject: (id: string, data: ProjectInput) => request<{ project: Project }>('PATCH', `/api/projects/${id}`, data),
  setContainerProject: (containerId: string, projectId: string | null) =>
    request<{ ok: true }>('PUT', `/api/containers/${containerId}/project`, { projectId }),

  preReceipts: (scope: 'mine' | 'open' = 'mine') =>
    request<{ items: PreReceipt[]; canSeeAll: boolean }>('GET', `/api/pre-receipts?scope=${scope}`),
  suggestPreReceipts: (q: string) => request<{ items: PreReceipt[] }>('GET', `/api/pre-receipts/suggest?q=${encodeURIComponent(q)}`),
  createPreReceipt: (data: { description: string; supplier?: string; orderRef?: string; note?: string; projectId?: string | null; expectedDate?: string | null }) =>
    request<{ id: string; code: string }>('POST', '/api/pre-receipts', data),
  cancelPreReceipt: (id: string) => request<{ ok: true }>('POST', `/api/pre-receipts/${id}/cancel`),

  search: (q: string) => request<SearchResult>('GET', `/api/search?q=${encodeURIComponent(q)}`),
  tree: () => request<{ locations: TreeLocation[]; containers: TreeContainer[] }>('GET', '/api/tree'),
  scan: (code: string) => request<ScanHit>('GET', `/api/scan/${encodeURIComponent(code)}`),
  orderTypes: (kind: TypeKind, codes: string[]) => request<{ ok: true }>('POST', `/api/${TYPE_PATHS[kind]}/order`, { codes }),
  deleteType: (kind: TypeKind, code: string) => request<{ ok: true }>('DELETE', `/api/${TYPE_PATHS[kind]}/${code}`),
  departures: (all = false) => request<{ departures: Departure[] }>('GET', `/api/departures?all=${all}`),
  createDeparture: (data: DepartureInput, key: string) =>
    request<{ id: string; code: string; message: string; movementNumber: number | null; containers: Array<{ id: string; code: string }> }>('POST', '/api/departures', data, key),
  returnDeparture: (id: string, to: PlaceRef | null, key: string) =>
    request<OpResult>('POST', `/api/departures/${id}/return`, to ? { toContainerId: to.containerId, toLocationId: to.locationId } : {}, key),
  extendDeparture: (id: string, data: { days?: number; dueDate?: string }) =>
    request<{ ok: true; message: string }>('POST', `/api/departures/${id}/extend`, data),
  basicUsers: () => request<{ users: Array<{ id: string; fullName: string }> }>('GET', '/api/users/basic'),

  /** Pide el PDF de etiquetas y lo descarga. */
  async downloadLabels(items: LabelRef[], format: LabelFormat): Promise<void> {
    const res = await send('POST', '/api/labels', { items, format });
    if (!res.ok) throw await failure(res);
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement('a');
    a.href = url;
    a.download = 'etiquetas-sga.pdf';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  },
};

export const ROLE_NAMES: Record<string, string> = {
  ADMIN_TECNICO: 'Administrador técnico',
  RESP_ALMACEN: 'Responsable de almacén',
  RESP_PROYECTO: 'Responsable de proyecto',
  USUARIO: 'Usuario estándar',
  CONSULTA: 'Usuario de consulta',
  RESP_COMPRA: 'Responsable de compra',
};

export const roleName = (code: string) => ROLE_NAMES[code] ?? code;

export const formatDateTime = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
    : 'Nunca';

export const errorMessage = (e: unknown) => (e instanceof ApiError ? e.message : 'Ha ocurrido un error inesperado');

/** Cantidad con la unidad, en formato español: «1.250 ud», «6,25 m». */
export const formatQty = (n: number | null | undefined, unit: string, tracking?: Tracking) => {
  if (tracking === 'NOT_TRACKED') return 'Hay';
  if (n === null || n === undefined) return '—';
  const text = `${n.toLocaleString('es-ES', { maximumFractionDigits: 4 })} ${unit}`;
  return tracking === 'ESTIMATED' ? `≈ ${text}` : text;
};

export const TRACKING_NAMES: Record<Tracking, string> = {
  EXACT: 'Exacto',
  ESTIMATED: 'Aproximado',
  NOT_TRACKED: 'Sin contar',
};

export type TypeKind = 'location' | 'container' | 'content';
const TYPE_PATHS: Record<TypeKind, string> = { location: 'location-types', container: 'container-types', content: 'content-types' };

export const MOVEMENT_NAMES: Record<string, string> = {
  RECEIPT: 'Entrada',
  WITHDRAWAL: 'Retirada',
  RETURN: 'Devolución',
  TRANSFER: 'Traslado',
  CONTAINER_MOVE: 'Movimiento de contenedor',
  COUNT: 'Recuento',
  ADJUSTMENT: 'Ajuste',
  LOAN_OUT: 'Préstamo',
  LOAN_RETURN: 'Devolución de préstamo',
  REVERSAL: 'Reverso',
  EXIT: 'Salida definitiva',
  EXIT_OUT: 'Salida temporal',
  EXIT_RETURN: 'Vuelta de salida',
};

export interface Departure {
  id: string;
  number: number;
  code: string;
  kind: 'DEFINITIVE' | 'TEMPORARY';
  status: 'OUT' | 'RETURNED' | 'DONE';
  destination: string;
  reason: string | null;
  dueAt: string | null;
  createdAt: string;
  returnedAt: string | null;
  overdue: boolean;
  containerId: string | null;
  containerCode: string | null;
  containerDescription: string | null;
  /** El contenedor se quedó en el taller para reutilizarlo; salió lo de dentro. */
  keptContainerId: string | null;
  keptContainerCode: string | null;
  fromCode: string | null;
  responsibleId: string;
  responsibleName: string;
  createdByName: string;
  returnedByName: string | null;
  lines: Array<{ materialId: string; internalRef: string; description: string; quantity: number | null; unitCode: string; fromCode: string | null }>;
}
export interface DepartureInput {
  kind: 'DEFINITIVE' | 'TEMPORARY';
  destination: string;
  reason?: string;
  days?: number;
  dueDate?: string;
  responsibleUserId?: string;
  containerId?: string;
  keepContainer?: boolean;
  lines?: Array<{ balanceId: string; quantity?: number }>;
}

export const formatDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '—';
