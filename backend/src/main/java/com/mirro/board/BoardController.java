package com.mirro.board;

import com.mirro.auth.AuthenticatedUser;
import com.mirro.board.BoardDtos.BoardDto;
import com.mirro.board.BoardDtos.ShareLinkDto;
import com.mirro.board.BoardDtos.ShareLinkRequest;
import com.mirro.board.BoardDtos.TitleRequest;
import com.mirro.permission.MemberDto;
import com.mirro.permission.MemberRequest;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.UUID;

/** Board endpoints. Permission checks happen inside the services, never in the frontend. */
@RestController
@RequestMapping("/api/boards")
public class BoardController {

    private final BoardService boards;
    private final ShareLinkService shareLinks;

    public BoardController(BoardService boards, ShareLinkService shareLinks) {
        this.boards = boards;
        this.shareLinks = shareLinks;
    }

    @GetMapping
    public List<BoardDto> mine(@AuthenticationPrincipal AuthenticatedUser user) {
        return boards.listForUser(user.id());
    }

    @GetMapping("/{boardId}")
    public BoardDto get(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID boardId) {
        return boards.get(boardId, user.id());
    }

    @PatchMapping("/{boardId}")
    public BoardDto rename(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID boardId,
                           @Valid @RequestBody TitleRequest request) {
        return boards.rename(boardId, user.id(), request.title());
    }

    @DeleteMapping("/{boardId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID boardId) {
        boards.delete(boardId, user.id());
    }

    @GetMapping("/{boardId}/members")
    public List<MemberDto> members(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID boardId) {
        return boards.members(boardId, user.id());
    }

    @PutMapping("/{boardId}/members")
    public MemberDto setMember(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID boardId,
                               @Valid @RequestBody MemberRequest request) {
        return boards.setMember(boardId, user.id(), request.email(), request.role());
    }

    @DeleteMapping("/{boardId}/members/{memberUserId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void removeMember(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID boardId,
                             @PathVariable UUID memberUserId) {
        boards.removeMember(boardId, user.id(), memberUserId);
    }

    @PostMapping("/{boardId}/share-links")
    @ResponseStatus(HttpStatus.CREATED)
    public ShareLinkDto createShareLink(@AuthenticationPrincipal AuthenticatedUser user,
                                        @PathVariable UUID boardId,
                                        @Valid @RequestBody ShareLinkRequest request) {
        return shareLinks.create(boardId, user.id(), request.role(), request.expiresInHours());
    }

    @GetMapping("/{boardId}/share-links")
    public List<ShareLinkDto> listShareLinks(@AuthenticationPrincipal AuthenticatedUser user,
                                             @PathVariable UUID boardId) {
        return shareLinks.list(boardId, user.id());
    }

    @DeleteMapping("/{boardId}/share-links/{token}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void revokeShareLink(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID boardId,
                                @PathVariable String token) {
        shareLinks.revoke(boardId, user.id(), token);
    }
}
