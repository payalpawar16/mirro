package com.mirro.eval;

import com.mirro.auth.AuthenticatedUser;
import com.mirro.common.ApiException;
import com.mirro.permission.BoardAccess;
import com.mirro.permission.Role;
import com.mirro.sync.SyncClient;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;
import java.util.UUID;
import java.util.regex.Pattern;

/**
 * Test hooks used by the automated evaluation. Only active when EVAL_ENABLED=true.
 * They go through exactly the same rules and the same live document as the browser:
 *  - the same JWT login and the same role check (BoardAccess) as the rest of the API,
 *  - the same Yjs document, through the sync server.
 */
@RestController
public class EvalController {

    private static final Pattern OBJECT_ID = Pattern.compile("[A-Za-z0-9_-]{1,64}");

    private final EvalGuard guard;
    private final EvalSessionService sessions;
    private final BoardAccess access;
    private final SyncClient sync;

    public EvalController(EvalGuard guard, EvalSessionService sessions, BoardAccess access, SyncClient sync) {
        this.guard = guard;
        this.sessions = sessions;
        this.access = access;
        this.sync = sync;
    }

    /** Public on purpose (the evaluation has no account yet) but only exists when the flag is on. */
    @PostMapping(value = "/api/eval/session", produces = MediaType.APPLICATION_JSON_VALUE)
    public Map<String, String> session() {
        guard.require();
        return sessions.create();
    }

    /** Any role that can see the board may read its objects. */
    @GetMapping(value = "/api/boards/{boardId}/objects", produces = MediaType.APPLICATION_JSON_VALUE)
    public ResponseEntity<String> list(@AuthenticationPrincipal AuthenticatedUser user,
                                       @PathVariable UUID boardId) {
        guard.require();
        access.require(boardId, user.id(), Role.VIEWER);
        return sync.call(HttpMethod.GET, boardId, null, null);
    }

    /** Creating objects needs EDITOR or OWNER: commenters and viewers get 403. */
    @PostMapping(value = "/api/boards/{boardId}/objects", produces = MediaType.APPLICATION_JSON_VALUE)
    public ResponseEntity<String> create(@AuthenticationPrincipal AuthenticatedUser user,
                                         @PathVariable UUID boardId,
                                         @RequestBody String body) {
        guard.require();
        access.require(boardId, user.id(), Role.EDITOR);
        return sync.call(HttpMethod.POST, boardId, null, body);
    }

    @PatchMapping(value = "/api/boards/{boardId}/objects/{objectId}", produces = MediaType.APPLICATION_JSON_VALUE)
    public ResponseEntity<String> update(@AuthenticationPrincipal AuthenticatedUser user,
                                         @PathVariable UUID boardId,
                                         @PathVariable String objectId,
                                         @RequestBody String body) {
        guard.require();
        access.require(boardId, user.id(), Role.EDITOR);
        if (!OBJECT_ID.matcher(objectId).matches()) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Invalid object id");
        }
        return sync.call(HttpMethod.PATCH, boardId, objectId, body);
    }
}
