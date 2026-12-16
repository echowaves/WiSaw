# Draw: comment-flow mechanisms (commit 233e3d96)

Sequence diagrams of the two flows the commit touches. `NEW`/`CHANGED` mark
what this commit adds or alters; everything else is pre-existing behavior the
diagram shows for context. Source for the walkthrough **draw** move.

## Flow A — comment-input flag → SearchFab visibility

```mermaid
sequenceDiagram
    participant U as User
    participant P as Photo expanded card
    participant L as PhotosList screen
    participant F as SearchFab

    U->>P: tap Add Comment
    P->>L: onCommentInputToggle true — effect reports open (src/components/Photo/index.js:623)
    L->>F: prop isCommentEditing = true
    F->>F: fade out + pointerEvents none (src/components/SearchFab/index.js:63)
    U->>P: cancel or submit — input closes
    P->>L: onCommentInputToggle false — effect re-run, batched into one commit
    Note over P,L: NEW — unmount cleanup (src/components/Photo/index.js:627)<br/>fires on card collapse, masonry cell recycle, photo deleted mid-edit
    P->>L: onCommentInputToggle false — via cleanup on unmount
    L->>F: prop isCommentEditing = false
    F->>F: fade in + touches re-enabled
```

## Flow B — comment add/delete → thumb comment line

```mermaid
sequenceDiagram
    participant U as User
    participant P as Photo expanded card
    participant B as photoRefreshBus
    participant H as useFeedLoader hook
    participant M as PhotosListMasonry
    participant T as ExpandableThumb

    U->>P: add or delete comment — mutation succeeds
    P->>B: emitPhotoRefresh photoId (src/components/Photo/index.js:943)
    B->>H: listener (src/hooks/useFeedLoader.js:117)
    H->>H: CHANGED — require Photo reducer at call time (was dynamic import)
    H->>H: getPhotoDetails — backend returns comments oldest-first
    H->>H: NEW — lastComment = comments last element (was comments first)
    H->>H: NEW — createFrozenPhoto wraps the item (was raw spread)
    H->>M: setPhotosList with updated item
    M->>T: item.lastComment (src/components/ExpandableThumb/index.js:98)
    T->>T: render newest comment line + counts
```
