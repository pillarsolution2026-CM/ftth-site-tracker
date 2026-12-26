import type {
  AsBuiltDrawingListResponse,
  AsBuiltEditDetail,
  AsBuiltEditListQuery,
  AsBuiltEditListResponse,
  AsBuiltLengthsResponse,
  AsBuiltStateResponse,
  DrawingStateSource,
} from '@ftth/shared';
import { AppError } from '../../../common/app-error.js';
import type { Clock } from '../../../common/clock.js';
import type {
  AsBuiltLengthsPort,
  AsBuiltReadQueries,
  AsBuiltScope,
  DrawingStateReader,
} from './ports.js';

export class ListAsBuiltEditsUseCase {
  constructor(private readonly queries: AsBuiltReadQueries) {}

  execute(input: {
    projectId: string;
    scope: AsBuiltScope;
    query: AsBuiltEditListQuery;
  }): Promise<AsBuiltEditListResponse> {
    return this.queries.listEdits(input.projectId, input.scope, input.query);
  }
}

export class GetAsBuiltEditUseCase {
  constructor(private readonly queries: AsBuiltReadQueries) {}

  async execute(input: {
    projectId: string;
    scope: AsBuiltScope;
    editId: string;
  }): Promise<AsBuiltEditDetail> {
    const detail = await this.queries.detail(input.projectId, input.scope, input.editId);
    if (!detail) throw new AppError('NOT_FOUND', 'As-Built edit not found');
    return detail;
  }
}

export class GetAsBuiltStateUseCase {
  constructor(private readonly queries: AsBuiltReadQueries) {}

  async execute(input: { projectId: string; scope: AsBuiltScope }): Promise<AsBuiltStateResponse> {
    const state = await this.queries.state(input.projectId, input.scope);
    if (!state) throw new AppError('NOT_FOUND', 'Project not found');
    return state;
  }
}

export class GetAsBuiltLengthsUseCase {
  constructor(private readonly lengths: AsBuiltLengthsPort) {}

  execute(input: { projectId: string; scope: AsBuiltScope }): Promise<AsBuiltLengthsResponse> {
    return this.lengths.routeLengths(input.projectId, input.scope);
  }
}

/** ADR-097: the published drawings the caller may open, for the picker of the As-Built page. */
export class ListAsBuiltDrawingsUseCase {
  constructor(private readonly drawings: DrawingStateReader) {}

  execute(input: { projectId: string; scope: AsBuiltScope }): Promise<AsBuiltDrawingListResponse> {
    return this.drawings.drawings(input.projectId, input.scope);
  }
}

/** ADR-097: one published drawing with everything recorded on it. */
export class GetDrawingStateUseCase {
  constructor(
    private readonly drawings: DrawingStateReader,
    private readonly clock: Clock,
  ) {}

  async execute(input: {
    projectId: string;
    drawingId: string;
    scope: AsBuiltScope;
  }): Promise<DrawingStateSource> {
    const { projectId, drawingId, scope } = input;
    const source = await this.drawings.source(projectId, drawingId, scope, this.clock.now());
    if (!source) throw new AppError('NOT_FOUND', 'No published drawing in your scope');
    return source;
  }
}
