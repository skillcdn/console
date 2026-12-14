# ADR-0268: What is kept of a picture is the parts its layout names, none longer than the layout gives it, at the cost of one copy of the file

- Status: Accepted
- Date: 2026-12-14
- Amends [ADR-0263](0263-a-picture-handed-in-is-kept-without-what-is-written-beside-its-image-and-one-that-cannot-be-read-to-its-end-is-refused.md) in what is kept of each kind (points 1 to 3) and in what keeping a picture costs. The rest stands. What a route answers is in [specs/rest.md](../specs/rest.md).

## Context

ADR-0263 keeps a picture by a list of what is kept. A review before its release found that the list held less than it said, and that the one pass cost more than a pass:

- A JPEG's segments were kept unless an application or a comment: a segment under a reserved marker, or one nobody knows, came through with whatever it carried.
- A part on the list was kept whole, however long. The header that says the density of a JPEG's pixels kept the smaller copy of the picture it may carry after it, which ADR-0263 says goes; the segment that says how its colours are coded, whatever was written after its twelve bytes; a PNG's end, bytes put into it; a frame of a moving WebP, any chunk put inside it; what times a frame of a GIF, blocks put after its own.
- Each part kept was held as a view of its own until the file was put together. A file of the largest size cut into parts of two bytes cost several hundred mebibytes and about a second before it was refused, from anyone who may hand in a file.

## Decision

1. **The list is of the parts a kind's layout names as the image, by their names.**
   - **A JPEG:** its start and its end; its frame, of whichever kind (the markers `0xC0` to `0xCF`, but `0xC8`), the tables of its codes among them; its tables, the count of its lines, its restart interval and what a picture kept in several sizes has (`0xDB` to `0xDF`); its scans, each with the restarts within it; and of what applications wrote, its colour profile (`ICC_PROFILE`), the density of its pixels (`JFIF`), how its colours are coded (`Adobe`) and the turn. A marker that stands alone where no scan is goes with every other segment.
   - **A PNG:** `IHDR`, `PLTE`, `IDAT`, `IEND`, `tRNS`, `gAMA`, `cHRM`, `sRGB`, `iCCP`, `cICP`, `mDCv`, `cLLi`, `sBIT`, `bKGD`, `pHYs`, `acTL`, `fcTL`, `fdAT`, and the turn.
   - **A WebP:** its header (`VP8X`), `VP8 `, `VP8L`, `ALPH`, `ICCP`, `ANIM`, `ANMF`, and the turn; inside a frame (`ANMF`), `ALPH`, `VP8 ` and `VP8L` alone.
   - **A GIF:** its screen with its colours, its frames, the block that times a frame, what an application wrote that says how it loops (`NETSCAPE2.0`, `ANIMEXTS1.0`) or is its colour profile (`ICCRGBG1012`), and its end.
2. **A part its layout gives a length is kept no longer than that.** The density of a JPEG's pixels is its header's fourteen bytes, written as carrying no smaller copy, and how its colours are coded is twelve. A PNG's end carries nothing, and a chunk of a PNG of another length than its layout gives it, a gamma that is not four bytes, is not the chunk the list names. A WebP's header is ten bytes and its looping six. What times a frame of a GIF is one block of four bytes and its looping one of three, with no block after either. A part shorter than its layout says is not that part, and goes. The pixels and a colour profile are as long as they are.
3. **A frame of a moving WebP is read as the file is:** one whose chunks cannot be read to the frame's end makes the picture one that cannot be read to its end (ADR-0263, point 4).
4. **Keeping a picture costs one copy of the file, however many parts it is cut into.** What is kept is moved down within the copy as the file is read, and nothing is made per part: no view of its bytes, no word of its name. The bytes sent are left as they are.
5. **The cost is held by what a call asks for, never by the clock.** A test counts the arrays of bytes a call makes and their bytes, for files of the largest size cut as small as each kind lets them be, kept and refused. A clock fails on a busy machine and passes on a fast one.

## Consequences

- What ADR-0263 says goes, goes: the smaller copy behind a JPEG's header, and what a file writes behind or inside a part of the image. A picture as a camera, a phone or an editor writes it comes through byte for byte as before, which tests hold for a JPEG of one scan and of several, of four inks and with restarts, a PNG with a palette, transparency and a profile, and a moving PNG, GIF and WebP.
- A file that carries a part of the image longer than its layout gives it loses what is past it, or the part: no writer of pictures makes one.
- A file of the largest size made of nothing but parts costs its copy and one reading of it, kept or refused.
- The bytes of the layout itself are kept as they were sent: the fill a JPEG may have before a marker of a part kept, the byte that pads a chunk of a WebP, the check of a PNG's chunk. They are not read against what they should be.
- **Rejected:** reading each part kept against its own layout, a table's entries or a chunk's check (that is decoding the picture, which ADR-0263 rejected, and what a sender puts into the pixels themselves is not this decision's to take out); joining parts that lie side by side before they are copied (a file that alternates a part kept and one dropped still costs by the part); a bound on how many parts a picture may have (a large picture as its writers make it has thousands); a bound on the time a test may take (the clock, above).
