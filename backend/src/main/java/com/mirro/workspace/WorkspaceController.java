package com.mirro.workspace;

import com.mirro.auth.AuthenticatedUser;
import com.mirro.board.BoardDtos.BoardDto;
import com.mirro.board.BoardDtos.TitleRequest;
import com.mirro.board.BoardService;
import com.mirro.permission.MemberDto;
import com.mirro.permission.MemberRequest;
import com.mirro.workspace.WorkspaceDtos.CreateWorkspaceRequest;
import com.mirro.workspace.WorkspaceDtos.WorkspaceDto;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.UUID;

/**
 * POST /api/workspaces                      create a workspace
 * GET  /api/workspaces                      my workspaces
 * POST /api/workspaces/{id}/members         add a person (workspace OWNER only)
 * POST /api/workspaces/{id}/boards          create a board (workspace OWNER or EDITOR)
 */
@RestController
@RequestMapping("/api/workspaces")
public class WorkspaceController {

    private final WorkspaceService workspaces;
    private final BoardService boards;

    public WorkspaceController(WorkspaceService workspaces, BoardService boards) {
        this.workspaces = workspaces;
        this.boards = boards;
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public WorkspaceDto create(@AuthenticationPrincipal AuthenticatedUser user,
                               @Valid @RequestBody CreateWorkspaceRequest request) {
        return workspaces.create(user.id(), request.name());
    }

    @GetMapping
    public List<WorkspaceDto> list(@AuthenticationPrincipal AuthenticatedUser user) {
        return workspaces.list(user.id());
    }

    @PostMapping("/{workspaceId}/members")
    public MemberDto addMember(@AuthenticationPrincipal AuthenticatedUser user,
                               @PathVariable UUID workspaceId,
                               @Valid @RequestBody MemberRequest request) {
        return workspaces.addMember(workspaceId, user.id(), request.email(), request.role());
    }

    @PostMapping("/{workspaceId}/boards")
    @ResponseStatus(HttpStatus.CREATED)
    public BoardDto createBoard(@AuthenticationPrincipal AuthenticatedUser user,
                                @PathVariable UUID workspaceId,
                                @Valid @RequestBody TitleRequest request) {
        return boards.create(workspaceId, user.id(), request.title());
    }
}
