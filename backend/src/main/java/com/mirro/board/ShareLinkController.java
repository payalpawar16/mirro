package com.mirro.board;

import com.mirro.auth.AuthenticatedUser;
import com.mirro.board.BoardDtos.BoardDto;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** POST /api/share-links/{token}/join : the logged-in user opens a share link. */
@RestController
@RequestMapping("/api/share-links")
public class ShareLinkController {

    private final ShareLinkService shareLinks;

    public ShareLinkController(ShareLinkService shareLinks) {
        this.shareLinks = shareLinks;
    }

    @PostMapping("/{token}/join")
    public BoardDto join(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable String token) {
        return shareLinks.join(token, user.id());
    }
}
